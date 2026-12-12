-- Agenda Google: guarda o refresh token de cada integrante (acesso só pelo servidor) e sincroniza prazos a cada 15 min.
create table if not exists public.agenda_google (
  membro_id text primary key,
  refresh_token text not null,
  updated_at timestamptz not null default now()
);
alter table public.agenda_google enable row level security;
-- sem políticas: só o servidor (service role) lê ou grava.

select cron.unschedule('sincronizar-agenda') where exists (select 1 from cron.job where jobname = 'sincronizar-agenda');
select cron.schedule('sincronizar-agenda', '*/15 * * * *', $$ select net.http_post(url := 'https://ieankkptijpxdqzhpiyt.supabase.co/functions/v1/sincronizar-agenda', headers := jsonb_build_object('x-aviso-token', (select decrypted_secret from vault.decrypted_secrets where name = 'aviso_token'))) $$);
