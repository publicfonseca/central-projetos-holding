-- Avisos automáticos de prazo (diário, 08:00 de Brasília)
-- Aplicar no banco: primeiro no projeto Empresa e, depois de aprovado, no projeto do grupo.
create or replace function public.gerar_avisos_prazo()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  criados integer := 0;
begin
  for r in
    select e.id as etapa_id, e.data as d
    from public.etapas e
    where coalesce(e.data->>'status','') not in ('concluido','excluido')
      and nullif(e.data->>'fim','') is not null
      and (e.data->>'fim')::date <= hoje + 1
      and nullif(e.data->>'responsavelId','') is not null
  loop
    if not exists (
      select 1 from public.notificacoes n
      where n.data->>'tipoAviso' = 'prazo'
        and n.data->>'etapaId' = r.etapa_id
        and n.data->>'dia' = hoje::text
    ) then
      insert into public.notificacoes (id, data, updated_at)
      values (
        gen_random_uuid()::text,
        jsonb_build_object(
          'membroId', r.d->>'responsavelId',
          'projetoId', r.d->>'projetoId',
          'etapaId', r.etapa_id,
          'texto', case when (r.d->>'fim')::date < hoje
                        then 'Tarefa atrasada: ' || coalesce(r.d->>'nome','')
                        else 'Prazo amanhã: ' || coalesce(r.d->>'nome','') end,
          't', (extract(epoch from now()) * 1000)::bigint,
          'lida', false,
          'tipoAviso', 'prazo',
          'dia', hoje::text,
          'enviarEmail', true
        ),
        now()
      );
      criados := criados + 1;
    end if;
  end loop;
  return criados;
end;
$$;

select cron.unschedule('avisos-prazo') where exists (select 1 from cron.job where jobname = 'avisos-prazo');
select cron.schedule('avisos-prazo', '0 11 * * *', 'select public.gerar_avisos_prazo()');
