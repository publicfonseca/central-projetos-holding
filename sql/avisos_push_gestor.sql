-- Avisos de prazo com push: tarefa atrasada também avisa o gestor do projeto; todo aviso de prazo vai para o celular.
create or replace function public.gerar_avisos_prazo()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  dest text;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  criados integer := 0;
begin
  for r in
    select e.id as etapa_id, e.data as d
    from public.etapas e
    where coalesce(e.data->>'status','') not in ('concluido','excluido')
      and nullif(e.data->>'fim','') is not null
      and (e.data->>'fim')::date <= hoje + 1
  loop
    for dest in
      select distinct x from (
        select r.d->>'responsavelId' as x
        union all
        select jsonb_array_elements_text(coalesce(r.d->'colab', '[]'::jsonb))
        union all
        select p.data->>'gestorId' from public.projetos p
        where p.id = r.d->>'projetoId' and (r.d->>'fim')::date < hoje
      ) integrantes
      where nullif(x,'') is not null
    loop
      if not exists (
        select 1 from public.notificacoes n
        where n.data->>'tipoAviso' = 'prazo'
          and n.data->>'etapaId' = r.etapa_id
          and n.data->>'membroId' = dest
          and n.data->>'dia' = hoje::text
      ) then
        insert into public.notificacoes (id, data, updated_at)
        values (gen_random_uuid()::text, jsonb_build_object(
          'membroId', dest,
          'projetoId', r.d->>'projetoId',
          'etapaId', r.etapa_id,
          'texto', case when (r.d->>'fim')::date < hoje
                        then 'Tarefa atrasada: ' || coalesce(r.d->>'nome','')
                        else 'Prazo amanhã: ' || coalesce(r.d->>'nome','') end,
          't', (extract(epoch from now()) * 1000)::bigint,
          'lida', false, 'tipoAviso', 'prazo', 'dia', hoje::text,
          'enviarEmail', true, 'pushPendente', true
        ), now());
        criados := criados + 1;
      end if;
    end loop;
  end loop;
  return criados;
end;
$$;
