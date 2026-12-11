-- Aviso de inatividade para a própria pessoa e para Dono/Administradores, com push no aparelho.
-- As chaves VAPID ficam na Vault (vapid_public e vapid_private): criar antes, com as chaves geradas (não versionar).
create table if not exists public.push_inscricoes (
  membro_id text primary key,
  subscription jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.push_inscricoes enable row level security;
create policy push_proprio on public.push_inscricoes for all
  using (membro_id = me_id()) with check (membro_id = me_id());

create or replace function public.chaves_push()
returns json language sql security definer set search_path = public, vault as $$
  select json_build_object(
    'public', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public'),
    'private', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private'))
$$;
revoke execute on function public.chaves_push() from public, anon, authenticated;
grant execute on function public.chaves_push() to service_role;

-- encerrar_inativos: registra a saída e cria os avisos (pessoa + Dono/Administradores)
create or replace function public.encerrar_inativos()
returns void language plpgsql security definer set search_path = public as $$
declare r record; dest text; nome text; ultimo_tipo text; ultimo_disp text;
begin
  for r in select s.membro_id, s.visto_em from public.sinal s
    where s.encerrado = false and s.visto_em < now() - interval '10 minutes'
  loop
    select a.tipo, a.dispositivo into ultimo_tipo, ultimo_disp
      from public.atividade a where a.membro_id = r.membro_id order by a.quando desc limit 1;
    if ultimo_tipo = 'entrada' then
      insert into public.atividade (id, membro_id, tipo, quando, dispositivo)
      values (gen_random_uuid()::text, r.membro_id, 'saida', r.visto_em, ultimo_disp);
      select m.data->>'nome' into nome from public.membros m where m.id = r.membro_id;
      for dest in select m.id from public.membros m
        where m.id = r.membro_id or m.data->>'papelAcesso' in ('owner','admin')
      loop
        insert into public.notificacoes (id, data, updated_at) values (gen_random_uuid()::text, jsonb_build_object(
          'membroId', dest,
          'texto', case when dest = r.membro_id then 'Sua sessão foi encerrada por inatividade (10 minutos).'
                        else coalesce(nome,'Um integrante') || ' ficou inativo e a sessão foi encerrada.' end,
          't', (extract(epoch from now()) * 1000)::bigint, 'lida', false,
          'tipoAviso', 'inatividade', 'enviarEmail', false, 'pushPendente', true), now());
      end loop;
    end if;
    update public.sinal set encerrado = true where membro_id = r.membro_id;
  end loop;
end $$;

-- Agendamento: envia os pushes a cada 2 minutos (função enviar-push)
select cron.unschedule('enviar-push-inatividade') where exists (select 1 from cron.job where jobname = 'enviar-push-inatividade');
select cron.schedule('enviar-push-inatividade', '*/2 * * * *', $$ select net.http_post(url := 'https://<PROJETO>.supabase.co/functions/v1/enviar-push', headers := jsonb_build_object('x-aviso-token', (select decrypted_secret from vault.decrypted_secrets where name = 'aviso_token'))) $$);
