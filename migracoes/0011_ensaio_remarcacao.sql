-- US-E1-08 (TSK-0026): historico de remarcacoes ("remarcado de ... para ..."). So insercao, como o historico de status.
-- estudio_id NOT NULL preenchido pelo banco com o estudio da sessao; RLS habilitada e FORCADA.
create table ensaio_remarcacao (
  id bigserial primary key,
  estudio_id text not null default current_setting('app.estudio_id', true),
  ensaio_id text not null,
  de_inicio timestamptz not null,
  de_fim timestamptz not null,
  para_inicio timestamptz not null,
  para_fim timestamptz not null,
  registrado_por text not null,
  criado_em timestamptz not null default now(),
  check (de_fim > de_inicio and para_fim > para_inicio),
  foreign key (estudio_id, ensaio_id) references ensaio (estudio_id, id),
  foreign key (estudio_id, registrado_por) references usuario (estudio_id, id)
);
create index ensaio_remarcacao_por_ensaio on ensaio_remarcacao (estudio_id, ensaio_id, id);
alter table ensaio_remarcacao enable row level security;
alter table ensaio_remarcacao force row level security;
create policy ensaio_remarcacao_isolamento on ensaio_remarcacao
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert on ensaio_remarcacao to app_rls;
grant usage on sequence ensaio_remarcacao_id_seq to app_rls;
create trigger ensaio_remarcacao_sem_alteracao before update or delete on ensaio_remarcacao
  for each row execute function historico_somente_insercao();
create trigger ensaio_remarcacao_sem_truncar before truncate on ensaio_remarcacao
  for each statement execute function historico_somente_insercao();
