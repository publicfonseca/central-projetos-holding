// Envia por e-mail (Gmail SMTP) os avisos marcados com enviarEmail e ainda não enviados.
// Destino: o e-mail do membro (membroId) ou, para convidados de fora, a lista emailsDireto.
// Assunto e cabeçalho: Empresa / Projeto / Tarefa / Setor. O corpo traz o link da tarefa.
// Segredos no Supabase: GMAIL_USER, GMAIL_APP_PASSWORD, AVISO_TOKEN, SITE_URL.
import nodemailer from "npm:nodemailer@6.9.13";
import { createClient } from "npm:@supabase/supabase-js@2";
import { montarAviso } from "../_shared/aviso.ts";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req) => {
  if (req.headers.get("x-aviso-token") !== Deno.env.get("AVISO_TOKEN")) {
    return new Response("não autorizado", { status: 401 });
  }
  const user = Deno.env.get("GMAIL_USER")!;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Reserva os avisos antes de enviar: chamadas simultâneas nunca pegam o mesmo aviso.
  const { data: pendentes, error } = await sb.rpc("reservar_avisos_email", { limite: 50 });
  if (error) return new Response(error.message, { status: 500 });

  const smtp = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 587, secure: false,
    auth: { user, pass: Deno.env.get("GMAIL_APP_PASSWORD")! },
  });

  let enviados = 0;
  const falhas: string[] = [];
  try {
    for (const n of pendentes ?? []) {
      let destinos: string[] = [];
      if (n.data.membroId) {
        const { data: m } = await sb.from("membros").select("data").eq("id", n.data.membroId).maybeSingle();
        if (m?.data?.email) destinos = [m.data.email];
      } else {
        destinos = Array.isArray(n.data.emailsDireto) ? n.data.emailsDireto : [];
      }
      if (!destinos.length) { falhas.push(n.id + ': sem destinatário com e-mail'); continue; }

      const { ctx, link } = await montarAviso(sb, n.data);
      const texto = String(n.data.texto ?? "");
      const html = `<div style="font-family:Arial,sans-serif;color:#222;max-width:560px">` +
        `<p style="color:#555;font-size:13px;margin:0 0 10px">${esc(ctx)}</p>` +
        `<p style="font-size:16px;margin:0 0 16px">${esc(texto)}</p>` +
        (link ? `<p><a href="${esc(link)}" style="background:#0073ea;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">Abrir tarefa no Projects</a></p>` : "") +
        `<p style="color:#999;font-size:12px">Projects · Central de Projetos da Holding</p></div>`;
      try {
        for (const para of destinos) {
          await smtp.sendMail({ from: `Projects <${user}>`, to: para, subject: ctx || "Projects", html,
            text: `${ctx}\n\n${texto}${link ? "\n\nAbrir tarefa: " + link : ""}` });
        }
        const { error: errMarca } = await sb.rpc("marcar_email_enviado", { aviso: n.id });
        if (errMarca) falhas.push(n.id + ': enviado, mas não marcado: ' + errMarca.message);
        enviados++;
      } catch (e) {
        falhas.push(n.id + ': ' + (e as Error).message);
      }
    }
  } finally {
    smtp.close();
  }
  return Response.json({ enviados, falhas });
});
