-- Versão Empresa: estrutura do sistema (sem dados) + configuração inicial da empresa
create table if not exists public.empresas (id text primary key, data jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists public.setores (id text primary key, data jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists public.membros (id text primary key, data jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists public.projetos (id text primary key, data jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists public.etapas (id text primary key, data jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists public.notificacoes (id text primary key, data jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists public.mensagens (id text primary key, projeto_id text not null, data jsonb not null default '{}', created_at timestamptz not null default now());
create index if not exists mensagens_projeto_idx on public.mensagens (projeto_id, created_at);
create unique index if not exists membros_email_unico on public.membros (lower(trim(both from (data->>'email')))) where coalesce(trim(both from (data->>'email')),'') <> '';
create unique index if not exists membros_telefone_unico on public.membros (regexp_replace(coalesce((data->>'telefone'),''), '\D', '', 'g')) where length(regexp_replace(coalesce((data->>'telefone'),''), '\D', '', 'g')) > 0;

-- Configuração inicial da empresa (uma linha só)
create table if not exists public.configuracao (id int primary key default 1 check (id = 1), nome text not null default '', endereco text not null default '', logo_url text not null default '', configurada boolean not null default false, updated_at timestamptz not null default now());
insert into public.configuracao (id) values (1) on conflict (id) do nothing;

-- Funções de acesso
create or replace function public.me_id() returns text language sql stable security definer set search_path to 'public' as $f$ select m.id from public.membros m where lower(m.data->>'email') = lower(auth.jwt()->>'email') limit 1 $f$;
create or replace function public.meu_papel() returns text language sql stable security definer set search_path to 'public' as $f$ select coalesce((select m.data->>'papelAcesso' from public.membros m where m.id = public.me_id()),'operador') $f$;
create or replace function public.eh_gestor(pid text) returns boolean language sql stable security definer set search_path to 'public' as $f$ select public.meu_papel() in ('owner','admin') or exists(select 1 from public.projetos p where p.id=pid and p.data->>'gestorId'=public.me_id()) $f$;
create or replace function public.projeto_visivel(pid text) returns boolean language sql stable security definer set search_path to 'public' as $f$ select public.meu_papel() in ('owner','admin') or exists (select 1 from public.projetos p where p.id=pid and (p.data->>'gestorId' = public.me_id() or (p.data->'equipe') ? public.me_id() or exists (select 1 from public.etapas e where e.data->>'projetoId'=pid and (e.data->>'responsavelId'=public.me_id() or (e.data->'colab') ? public.me_id())))) $f$;

create or replace function public.proteger_papel() returns trigger language plpgsql security definer set search_path to 'public' as $f$ begin if new.data->>'papelAcesso' is distinct from old.data->>'papelAcesso' and public.meu_papel() not in ('owner','admin') then raise exception 'Somente o administrador pode alterar a função de acesso'; end if; return new; end $f$;
create or replace function public.proteger_gestor() returns trigger language plpgsql security definer set search_path to 'public' as $f$ begin if new.data->>'gestorId' is distinct from old.data->>'gestorId' and not public.eh_gestor(old.id) then raise exception 'Somente o gestor do projeto ou o administrador pode trocar o gestor'; end if; return new; end $f$;
create or replace function public.checar_atualizacoes() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare o jsonb; x jsonb;
begin
  for o in select value from jsonb_array_elements(coalesce(old.data->'updates','[]'::jsonb)) loop
    if not exists (select 1 from jsonb_array_elements(coalesce(new.data->'updates','[]'::jsonb)) v where v->>'t' = o->>'t') then
      if not public.eh_gestor(old.data->>'projetoId') then raise exception 'Somente o gestor do projeto pode excluir uma atualização'; end if;
    end if;
  end loop;
  for x in select value from jsonb_array_elements(coalesce(new.data->'updates','[]'::jsonb)) loop
    select value into o from jsonb_array_elements(coalesce(old.data->'updates','[]'::jsonb)) where value->>'t' = x->>'t' limit 1;
    if found and (o->>'txt') is distinct from (x->>'txt') then
      if (o->>'by') is distinct from public.me_id() then raise exception 'Somente quem escreveu a atualização pode editá-la'; end if;
      if btrim(coalesce(x->>'txt','')) = '' then raise exception 'A atualização não pode ficar em branco'; end if;
    end if;
  end loop;
  return new;
end $f$;

drop trigger if exists membros_papel on public.membros;
create trigger membros_papel before update on public.membros for each row execute function public.proteger_papel();
drop trigger if exists projetos_gestor on public.projetos;
create trigger projetos_gestor before update on public.projetos for each row execute function public.proteger_gestor();
drop trigger if exists etapas_atualizacoes on public.etapas;
create trigger etapas_atualizacoes before update on public.etapas for each row execute function public.checar_atualizacoes();

-- Permissões (RLS)
alter table public.empresas enable row level security;
alter table public.setores enable row level security;
alter table public.membros enable row level security;
alter table public.projetos enable row level security;
alter table public.etapas enable row level security;
alter table public.notificacoes enable row level security;
alter table public.mensagens enable row level security;
alter table public.configuracao enable row level security;

create policy membros_editar_proprio_ou_admin on public.membros for update using (id = public.me_id() or public.meu_papel() in ('owner','admin')) with check (id = public.me_id() or public.meu_papel() in ('owner','admin'));
create policy membros_admin_inclui on public.membros for insert with check (public.meu_papel() in ('owner','admin'));
create policy membros_admin_remove on public.membros for delete using (public.meu_papel() in ('owner','admin'));
create policy membros_ver_tudo on public.membros for select using (public.me_id() is not null);
create policy projetos_ver_visiveis on public.projetos for select using (public.projeto_visivel(id));
create policy projetos_criar on public.projetos for insert with check (true);
create policy projetos_editar_gestor on public.projetos for update using (public.eh_gestor(id)) with check (public.eh_gestor(id));
create policy projetos_excluir_gestor on public.projetos for delete using (public.eh_gestor(id));
create policy empresas_cadastro_admin on public.empresas for all using (public.meu_papel() in ('owner','admin')) with check (public.meu_papel() in ('owner','admin'));
create policy empresas_ver_tudo on public.empresas for select using (public.me_id() is not null);
create policy setores_cadastro_admin on public.setores for all using (public.meu_papel() in ('owner','admin')) with check (public.meu_papel() in ('owner','admin'));
create policy setores_ver_tudo on public.setores for select using (public.me_id() is not null);
create policy etapas_ver_tarefas on public.etapas for select using (public.projeto_visivel(data->>'projetoId'));
create policy etapas_criar_tarefa on public.etapas for insert with check (public.projeto_visivel(data->>'projetoId'));
create policy etapas_editar_tarefa on public.etapas for update using (public.projeto_visivel(data->>'projetoId')) with check (public.projeto_visivel(data->>'projetoId'));
create policy etapas_excluir_tarefa on public.etapas for delete using (public.eh_gestor(data->>'projetoId'));
create policy mensagens_ver_sala on public.mensagens for select using (public.projeto_visivel(projeto_id));
create policy mensagens_falar_sala on public.mensagens for insert with check (public.projeto_visivel(projeto_id));
create policy mensagens_editar_propria_fala on public.mensagens for update using (data->>'autorId' = public.me_id()) with check (data->>'autorId' = public.me_id());
create policy mensagens_excluir_fala_gestor on public.mensagens for delete using (exists (select 1 from public.projetos p where p.id = mensagens.projeto_id and p.data->>'gestorId' = public.me_id()));
create policy notificacoes_ver_proprias on public.notificacoes for select using (data->>'membroId' = public.me_id());
create policy notificacoes_criar on public.notificacoes for insert with check (true);
create policy notificacoes_marcar_lido on public.notificacoes for update using (data->>'membroId' = public.me_id()) with check (data->>'membroId' = public.me_id());
create policy configuracao_ver on public.configuracao for select using (public.me_id() is not null);
create policy configuracao_editar_admin on public.configuracao for update using (public.meu_papel() in ('owner','admin')) with check (public.meu_papel() in ('owner','admin'));

-- Tempo real
alter publication supabase_realtime add table public.empresas, public.setores, public.membros, public.projetos, public.etapas, public.notificacoes, public.mensagens, public.configuracao;

-- Logomarca da empresa (bucket público, upload só de owner/admin)
insert into storage.buckets (id, name, public) values ('marca','marca',true) on conflict (id) do nothing;
create policy marca_ver on storage.objects for select using (bucket_id = 'marca');
create policy marca_enviar_admin on storage.objects for insert with check (bucket_id = 'marca' and public.meu_papel() in ('owner','admin'));
create policy marca_trocar_admin on storage.objects for update using (bucket_id = 'marca' and public.meu_papel() in ('owner','admin'));
