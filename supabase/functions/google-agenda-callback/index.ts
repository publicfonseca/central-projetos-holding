// Recebe o retorno do Google, troca o código por token e guarda o refresh token do integrante.
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const code = u.searchParams.get("code");
  const [membro, site] = (u.searchParams.get("state") ?? "").split("|");
  if (!code || !membro || !/^https:\/\//.test(site ?? "")) return new Response("falha", { status: 400 });
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: Deno.env.get("GOOGLE_CLIENT_ID")!,
      client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!,
      redirect_uri: Deno.env.get("SUPABASE_URL")! + "/functions/v1/google-agenda-callback",
      grant_type: "authorization_code",
    }),
  });
  const j = await r.json();
  if (!j.refresh_token) return Response.redirect(site + "/#perfil?agenda=erro", 302);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  await sb.from("agenda_google").upsert({ membro_id: membro, refresh_token: j.refresh_token, updated_at: new Date().toISOString() });
  return Response.redirect(site + "/#perfil?agenda=ok", 302);
});
