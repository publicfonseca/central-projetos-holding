-- Retira o aviso de "sistema inativo" (sessão encerrada após 10 minutos sem atividade).
-- A saída continua registrada em atividade; deixam de ser criados os avisos (sistema e push) de inatividade.
-- Não remove o agendamento enviar-push-inatividade: ele também envia os demais avisos pendentes.

create or replace function public.encerrar_inativos()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r record; ultimo_tipo text; ultimo_disp text;
begin
  for r in select s.membro_id, s.visto_em from public.sinal s
    where s.encerrado = false and s.visto_em < now() - interval '10 minutes'
  loop
    select a.tipo, a.dispositivo into ultimo_tipo, ultimo_disp
      from public.atividade a where a.membro_id = r.membro_id order by a.quando desc limit 1;
    if ultimo_tipo = 'entrada' then
      insert into public.atividade (id, membro_id, tipo, quando, dispositivo)
      values (gen_random_uuid()::text, r.membro_id, 'saida', r.visto_em, ultimo_disp);
    end if;
    update public.sinal set encerrado = true where membro_id = r.membro_id;
  end loop;
end $$;

-- Opcional: apaga os avisos de inatividade já criados.
delete from public.notificacoes where data->>'tipoAviso' = 'inatividade';
