// Envia por e-mail (Gmail SMTP) os avisos marcados com enviarEmail e ainda não enviados.
// Segredos no Supabase: GMAIL_USER, GMAIL_APP_PASSWORD, AVISO_TOKEN (token interno chamado pelo pg_cron).
import nodemailer from "npm:nodemailer@6.9.13";
import { createClient } from "npm:@supabase/supabase-js@2";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req) => {
  if (req.headers.get("x-aviso-token") !== Deno.env.get("AVISO_TOKEN")) {
    return new Response("não autorizado", { status: 401 });
  }
  const user = Deno.env.get("GMAIL_USER")!;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: pendentes, error } = await sb
    .from("notificacoes")
    .select("id,data")
    .eq("data->>enviarEmail", "true")
    .or("data->>emailEnviado.is.null,data->>emailEnviado.neq.true")
    .limit(50);
  if (error) return new Response(error.message, { status: 500 });

  const smtp = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 587, secure: false,
    auth: { user, pass: Deno.env.get("GMAIL_APP_PASSWORD")! },
  });

  let enviados = 0;
  const falhas: string[] = [];
  try {
    for (const n of pendentes ?? []) {
      const { data: m } = await sb.from("membros").select("data").eq("id", n.data.membroId).maybeSingle();
      const para = m?.data?.email;
      if (!para) { falhas.push(n.id + ': membro sem e-mail'); continue; }
      try {
        await smtp.sendMail({
          from: `Projects <${user}>`,
          to: para,
          subject: 'Projects: aviso de prazo',
          html: `<p>${esc(String(n.data.texto ?? ''))}</p><p>Acesse o Projects para ver os detalhes.</p>`,
        });
        await sb.from("notificacoes").update({ data: { ...n.data, emailEnviado: true } }).eq("id", n.id);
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
