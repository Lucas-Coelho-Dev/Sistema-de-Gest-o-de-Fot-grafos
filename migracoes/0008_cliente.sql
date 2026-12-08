-- US-E1-04 (TSK-0022): cadastro de cliente. SEM campos de saude (sao da US-E1-05 / TSK-0023).
-- estudio_id NOT NULL com valor padrao tirado do estudio da sessao: o registro novo recebe o estudio do usuario logado.
create table cliente (
  id text primary key default gen_random_uuid()::text,
  estudio_id text not null default current_setting('app.estudio_id', true) references estudio(id),
  nome text not null check (length(trim(nome)) between 2 and 120),
  whatsapp text not null check (whatsapp ~ '^55[0-9]{10,11}$'),
  email text check (email is null or length(email) <= 254),
  tipo_ensaio text check (tipo_ensaio is null or tipo_ensaio in ('gestante', 'recem_nascido', 'familia', 'datas_comemorativas', 'outro')),
  como_conheceu text check (como_conheceu is null or length(como_conheceu) <= 120),
  responsaveis text check (responsaveis is null or length(responsaveis) <= 200),
  observacoes text check (observacoes is null or length(observacoes) <= 2000),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (estudio_id, id)
);
create index cliente_por_nome on cliente (estudio_id, lower(nome));
alter table cliente enable row level security;
alter table cliente force row level security;
create policy cliente_isolamento on cliente
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update on cliente to app_rls;

create table cliente_filho (
  id text primary key default gen_random_uuid()::text,
  estudio_id text not null default current_setting('app.estudio_id', true),
  cliente_id text not null,
  nome text not null check (length(trim(nome)) between 1 and 120),
  nascimento date,
  ordem integer not null default 0,
  foreign key (estudio_id, cliente_id) references cliente (estudio_id, id) on delete cascade
);
alter table cliente_filho enable row level security;
alter table cliente_filho force row level security;
create policy cliente_filho_isolamento on cliente_filho
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update, delete on cliente_filho to app_rls;
