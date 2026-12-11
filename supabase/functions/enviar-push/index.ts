// Envia notificações push (navegador/celular) para avisos marcados com pushPendente.
// Chaves VAPID vêm do banco (Vault, via função chaves_push). Token interno: segredo AVISO_TOKEN.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  if (req.headers.get("x-aviso-token") !== Deno.env.get("AVISO_TOKEN")) {
    return new Response("não autorizado", { status: 401 });
  }
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: chaves, error: errChaves } = await sb.rpc("chaves_push");
  if (errChaves || !chaves) return new Response("chaves indisponíveis", { status: 500 });

  const vapid = { subject: "mailto:publicfonseca@gmail.com", publicKey: chaves.public, privateKey: chaves.private };
  const { data: pendentes, error } = await sb
    .from("notificacoes").select("id,data").eq("data->>pushPendente", "true").limit(100);
  if (error) return new Response(error.message, { status: 500 });

  let enviados = 0;
  let removidos = 0;
  for (const n of pendentes ?? []) {
    const { data: inscricoes } = await sb
      .from("push_inscricoes").select("membro_id,subscription").eq("membro_id", n.data.membroId);
    for (const ins of inscricoes ?? []) {
      try {
        await webpush.sendNotification(ins.subscription, JSON.stringify({
          title: "Projects", body: String(n.data.texto ?? ""), url: "/",
        }), { vapidDetails: vapid, TTL: 3600 });
        enviados++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          await sb.from("push_inscricoes").delete().eq("membro_id", ins.membro_id);
          removidos++;
        }
      }
    }
    await sb.from("notificacoes").update({ data: { ...n.data, pushPendente: false } }).eq("id", n.id);
  }
  return Response.json({ enviados, removidos, avisos: pendentes?.length ?? 0 });
});
