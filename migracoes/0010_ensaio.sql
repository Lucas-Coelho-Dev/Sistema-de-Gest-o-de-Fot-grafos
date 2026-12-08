-- US-E1-07 (TSK-0025): ensaios e historico de status; intervalo minimo entre ensaios externos (configuravel).
-- estudio_id NOT NULL preenchido pelo banco com o estudio da sessao; RLS habilitada e FORCADA em todas as tabelas novas.
-- Horarios: instantes (timestamptz); a aplicacao converte de/para America/Sao_Paulo.

-- Minimo em minutos entre ensaios externos consecutivos (padrao proposto: 60; a fotografa ajusta). 0 desliga o aviso.
alter table config_estudio add column intervalo_externo_min integer not null default 60 check (intervalo_externo_min between 0 and 600);

create table ensaio (
  id text primary key default gen_random_uuid()::text,
  estudio_id text not null default current_setting('app.estudio_id', true) references estudio(id),
  cliente_id text not null,
  tipo text not null check (tipo in ('gestante', 'recem_nascido', 'familia', 'datas_comemorativas', 'outro')),
  inicio timestamptz not null,
  fim timestamptz not null,
  duracao_min integer not null check (duracao_min between 15 and 720),
  local_tipo text not null check (local_tipo in ('estudio', 'externo')),
  endereco text check (endereco is null or length(endereco) <= 300),
  observacoes text check (observacoes is null or length(observacoes) <= 2000),
  status text not null default 'aguardando_sinal' check (status in ('aguardando_sinal', 'confirmado', 'realizado', 'cancelado', 'faltou')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (fim > inicio),
  check (local_tipo <> 'externo' or (endereco is not null and length(trim(endereco)) > 0)),
  unique (estudio_id, id),
  foreign key (estudio_id, cliente_id) references cliente (estudio_id, id)
);
create index ensaio_por_inicio on ensaio (estudio_id, inicio);
create index ensaio_por_cliente on ensaio (estudio_id, cliente_id);
alter table ensaio enable row level security;
alter table ensaio force row level security;
create policy ensaio_isolamento on ensaio
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update on ensaio to app_rls;

-- Historico de status: so insercao (app_rls sem UPDATE/DELETE e gatilhos, funcao criada na migracao 0009).
create table ensaio_status_historico (
  id bigserial primary key,
  estudio_id text not null default current_setting('app.estudio_id', true),
  ensaio_id text not null,
  status text not null check (status in ('aguardando_sinal', 'confirmado', 'realizado', 'cancelado', 'faltou')),
  registrado_por text not null,
  criado_em timestamptz not null default now(),
  foreign key (estudio_id, ensaio_id) references ensaio (estudio_id, id),
  foreign key (estudio_id, registrado_por) references usuario (estudio_id, id)
);
create index ensaio_status_por_ensaio on ensaio_status_historico (estudio_id, ensaio_id, id);
alter table ensaio_status_historico enable row level security;
alter table ensaio_status_historico force row level security;
create policy ensaio_status_historico_isolamento on ensaio_status_historico
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert on ensaio_status_historico to app_rls;
grant usage on sequence ensaio_status_historico_id_seq to app_rls;
create trigger ensaio_status_sem_alteracao before update or delete on ensaio_status_historico
  for each row execute function historico_somente_insercao();
create trigger ensaio_status_sem_truncar before truncate on ensaio_status_historico
  for each statement execute function historico_somente_insercao();
