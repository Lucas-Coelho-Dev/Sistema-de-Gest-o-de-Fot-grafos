-- Esquema base: estudio, usuario, sessao, auditoria. Toda tabela de dados tem estudio_id e RLS FORCADA.
-- Privilegio minimo para app_rls: sem acesso a schema_migracoes, sem CREATE, sem TEMP.
revoke all on table schema_migracoes from public;
revoke all on table schema_migracoes from app_rls;
revoke create on schema public from public;
revoke create on schema public from app_rls;
grant usage on schema public to app_rls;

create table estudio (
  id text primary key default gen_random_uuid()::text,
  nome text not null check (length(trim(nome)) > 0),
  criado_em timestamptz not null default now()
);
alter table estudio enable row level security;
alter table estudio force row level security;
create policy estudio_isolamento on estudio
  using (id = current_setting('app.estudio_id', true))
  with check (id = current_setting('app.estudio_id', true));
grant select, insert, update on estudio to app_rls;

create table usuario (
  id text primary key default gen_random_uuid()::text,
  estudio_id text not null references estudio(id),
  email text not null check (length(trim(email)) > 0),
  nome text not null,
  senha_hash text not null,
  ativo boolean not null default true,
  tentativas_falhas integer not null default 0,
  bloqueado_ate timestamptz,
  criado_em timestamptz not null default now(),
  unique (estudio_id, id)
);
create unique index usuario_email_unico on usuario (lower(email));
alter table usuario enable row level security;
alter table usuario force row level security;
create policy usuario_isolamento on usuario
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update, delete on usuario to app_rls;

create table sessao (
  id text primary key, -- resumo (hash) do token; o token nunca e guardado
  estudio_id text not null,
  usuario_id text not null,
  criada_em timestamptz not null default now(),
  ultimo_uso timestamptz not null default now(),
  expira_em timestamptz not null,
  foreign key (estudio_id, usuario_id) references usuario (estudio_id, id) on delete cascade
);
alter table sessao enable row level security;
alter table sessao force row level security;
create policy sessao_isolamento on sessao
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update, delete on sessao to app_rls;

-- Auditoria: somente insercao. Duas travas: (1) app_rls so tem SELECT/INSERT; (2) gatilhos recusam
-- UPDATE/DELETE/TRUNCATE ate para o dono do banco.
create table auditoria (
  id bigserial primary key,
  estudio_id text not null,
  usuario_id text,
  acao text not null,
  entidade text,
  entidade_id text,
  detalhes jsonb,
  criado_em timestamptz not null default now()
);
alter table auditoria enable row level security;
alter table auditoria force row level security;
create policy auditoria_leitura on auditoria for select
  using (estudio_id = current_setting('app.estudio_id', true));
create policy auditoria_insercao on auditoria for insert
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert on auditoria to app_rls;
grant usage on sequence auditoria_id_seq to app_rls;

create function auditoria_somente_insercao() returns trigger language plpgsql as $$
begin
  raise exception 'auditoria e somente insercao: % recusado', tg_op using errcode = '42501';
end
$$;
create trigger auditoria_sem_alteracao before update or delete on auditoria
  for each row execute function auditoria_somente_insercao();
create trigger auditoria_sem_truncar before truncate on auditoria
  for each statement execute function auditoria_somente_insercao();
