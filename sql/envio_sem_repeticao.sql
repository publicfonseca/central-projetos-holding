-- Evita e-mails e push repetidos: cada aviso é reservado de forma atômica antes do envio.
-- Uma reserva não concluída expira em 10 minutos e o aviso volta para a fila.
create or replace function public.reservar_avisos_email(limite integer default 50)
returns table (id text, data jsonb)
language sql security definer set search_path to 'public'
as $$
  update public.notificacoes n
     set data = n.data || jsonb_build_object('emailReservadoEm', extract(epoch from now()))
   where n.id in (
     select x.id from public.notificacoes x
      where x.data->>'enviarEmail' = 'true'
        and coalesce(x.data->>'emailEnviado','') <> 'true'
        and coalesce((x.data->>'emailReservadoEm')::numeric, 0) < extract(epoch from now()) - 600
      order by x.updated_at
      limit limite
      for update skip locked)
  returning n.id, n.data
$$;

create or replace function public.reservar_avisos_push(limite integer default 100)
returns table (id text, data jsonb)
language sql security definer set search_path to 'public'
as $$
  update public.notificacoes n
     set data = n.data || '{"pushPendente": false}'::jsonb
   where n.id in (
     select x.id from public.notificacoes x
      where x.data->>'pushPendente' = 'true'
      order by x.updated_at
      limit limite
      for update skip locked)
  returning n.id, n.data
$$;

-- Marca só o campo de envio, sem regravar o aviso inteiro.
create or replace function public.marcar_email_enviado(aviso text)
returns void
language sql security definer set search_path to 'public'
as $$ update public.notificacoes set data = data || '{"emailEnviado": true}'::jsonb where id = aviso $$;

revoke all on function public.reservar_avisos_email(integer) from public, anon, authenticated;
revoke all on function public.reservar_avisos_push(integer) from public, anon, authenticated;
revoke all on function public.marcar_email_enviado(text) from public, anon, authenticated;
grant execute on function public.reservar_avisos_email(integer) to service_role;
grant execute on function public.reservar_avisos_push(integer) to service_role;
grant execute on function public.marcar_email_enviado(text) to service_role;

-- O gatilho só dispara quando o aviso passa a precisar de e-mail, e não a cada alteração dele.
create or replace function public.disparar_envio_email()
returns trigger
language plpgsql security definer set search_path to 'public', 'extensions', 'vault'
as $$
begin
  if coalesce(new.data->>'enviarEmail', '') = 'true' and coalesce(new.data->>'emailEnviado', '') <> 'true' then
    if tg_op = 'UPDATE' then
      if coalesce(old.data->>'enviarEmail', '') = 'true' and coalesce(old.data->>'emailEnviado', '') <> 'true' then
        return new;
      end if;
    end if;
    perform net.http_post(
      url := 'https://srghyzsuosogthwyxvjn.supabase.co/functions/v1/enviar-avisos',
      headers := jsonb_build_object('x-aviso-token', (select decrypted_secret from vault.decrypted_secrets where name = 'aviso_token'))
    );
  end if;
  return new;
end $$;
