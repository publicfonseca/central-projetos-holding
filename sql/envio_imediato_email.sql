-- Envio de e-mail imediato ao criar tarefa/reunião + varredura de segurança a cada 30 min.
-- Rodar no SQL Editor do projeto central-projetos-holding (ref ieankkptijpxdqzhpiyt).

-- 1) Gatilho: ao gravar uma notificação com e-mail pendente, chama enviar-avisos na hora.
create or replace function public.disparar_envio_email()
returns trigger language plpgsql security definer set search_path = public, extensions, vault as $$
begin
  if coalesce(new.data->>'enviarEmail', '') = 'true' and coalesce(new.data->>'emailEnviado', '') <> 'true' then
    perform net.http_post(
      url := 'https://ieankkptijpxdqzhpiyt.supabase.co/functions/v1/enviar-avisos',
      headers := jsonb_build_object('x-aviso-token', (select decrypted_secret from vault.decrypted_secrets where name = 'aviso_token'))
    );
  end if;
  return new;
end $$;

drop trigger if exists trg_envio_email on public.notificacoes;
create trigger trg_envio_email
  after insert or update on public.notificacoes
  for each row execute function public.disparar_envio_email();

-- 2) Varredura de segurança a cada 30 min: só chama a função se houver e-mail pendente.
select cron.unschedule('enviar-avisos-email');

select cron.schedule('enviar-avisos-email', '*/30 * * * *', $cron$
do $$
begin
  if exists (
    select 1 from public.notificacoes
    where data->>'enviarEmail' = 'true' and coalesce(data->>'emailEnviado', '') <> 'true'
  ) then
    perform net.http_post(
      url := 'https://ieankkptijpxdqzhpiyt.supabase.co/functions/v1/enviar-avisos',
      headers := jsonb_build_object('x-aviso-token', (select decrypted_secret from vault.decrypted_secrets where name = 'aviso_token'))
    );
  end if;
end $$;
$cron$);

-- 3) Conferência
select jobname, schedule, active from cron.job order by jobid;
