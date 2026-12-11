// Cria/atualiza/remove, na agenda Google de cada integrante da tarefa (responsável e colaboradores),
// o evento do prazo. Chamada pelo pg_cron com o token interno AVISO_TOKEN.
import { createClient } from "npm:@supabase/supabase-js@2";

const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const diaSeguinte = (iso: string) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

Deno.serve(async (req) => {
  if (req.headers.get("x-aviso-token") !== Deno.env.get("AVISO_TOKEN")) return new Response("não autorizado", { status: 401 });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: contas } = await sb.from("agenda_google").select("membro_id,refresh_token");
  const acesso: Record<string, string> = {};
  for (const c of contas ?? []) {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: c.refresh_token, grant_type: "refresh_token" }),
    });
    const j = await r.json();
    if (j.access_token) acesso[c.membro_id] = j.access_token;
  }
  const { data: projetos } = await sb.from("projetos").select("id,data");
  const nomeProjeto: Record<string, string> = Object.fromEntries((projetos ?? []).map((p) => [p.id, p.data?.nome ?? ""]));
  const { data: etapas } = await sb.from("etapas").select("id,data");
  let criados = 0, atualizados = 0, removidos = 0;

  for (const e of etapas ?? []) {
    const d = e.data ?? {};
    const gcal: Record<string, string> = { ...(d.gcal ?? {}) };
    const ativa = !!d.fim && !["concluido", "excluido"].includes(d.status);
    // integrantes da tarefa: responsável + colaboradores
    const alvo = new Set<string>(ativa ? [d.responsavelId, ...(d.colab ?? [])].filter(Boolean) : []);
    let mudou = false;

    for (const mid of Object.keys(gcal)) {
      if (!alvo.has(mid)) {
        const t = acesso[mid];
        if (t) await fetch(`${API}/${gcal[mid]}`, { method: "DELETE", headers: { authorization: "Bearer " + t } });
        delete gcal[mid]; mudou = true; removidos++;
      }
    }
    for (const mid of alvo) {
      const t = acesso[mid];
      if (!t) continue;
      const corpo = JSON.stringify({
        summary: "Projects: " + (d.nome ?? "Tarefa") + (nomeProjeto[d.projetoId] ? " (" + nomeProjeto[d.projetoId] + ")" : ""),
        description: "Prazo da tarefa no sistema Projects.",
        start: { date: d.fim }, end: { date: diaSeguinte(d.fim) },
      });
      let ok = false;
      if (gcal[mid]) {
        const r = await fetch(`${API}/${gcal[mid]}`, { method: "PATCH", headers: { authorization: "Bearer " + t, "content-type": "application/json" }, body: corpo });
        if (r.ok) { ok = true; atualizados++; } else { delete gcal[mid]; mudou = true; }
      }
      if (!ok) {
        const r = await fetch(API, { method: "POST", headers: { authorization: "Bearer " + t, "content-type": "application/json" }, body: corpo });
        const j = await r.json();
        if (j.id) { gcal[mid] = j.id; criados++; mudou = true; }
      }
    }
    if (mudou) await sb.from("etapas").update({ data: { ...d, gcal } }).eq("id", e.id);
  }
  return Response.json({ criados, atualizados, removidos });
});
