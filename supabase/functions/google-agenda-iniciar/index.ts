// Inicia a conexão da agenda Google de um integrante. Parâmetros: membro, site.
Deno.serve((req) => {
  const u = new URL(req.url);
  const membro = u.searchParams.get("membro") ?? "";
  const site = u.searchParams.get("site") ?? "";
  if (!membro || !/^https:\/\//.test(site)) return new Response("parâmetros inválidos", { status: 400 });
  const p = new URLSearchParams({
    client_id: Deno.env.get("GOOGLE_CLIENT_ID")!,
    redirect_uri: Deno.env.get("SUPABASE_URL")! + "/functions/v1/google-agenda-callback",
    response_type: "code",
    scope: "https://www.googleapis.com/auth/calendar.events",
    access_type: "offline",
    prompt: "consent",
    state: membro + "|" + site,
  });
  return Response.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + p.toString(), 302);
});
