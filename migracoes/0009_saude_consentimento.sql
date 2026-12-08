-- US-E1-05 (TSK-0023): dados de saude (sensiveis, so na ficha) e consentimentos com historico imutavel.
-- Todas as tabelas: estudio_id NOT NULL preenchido pelo banco com o estudio da sessao; RLS habilitada e FORCADA.

-- Saude: uma linha por cliente, opcional. O app so insere e atualiza. O dado NUNCA vai para a auditoria.
create table cliente_saude (
  estudio_id text not null default current_setting('app.estudio_id', true),
  cliente_id text not null,
  semanas_gestacao integer check (semanas_gestacao is null or semanas_gestacao between 1 and 45),
  data_prevista_parto date,
  observacoes_saude text check (observacoes_saude is null or length(observacoes_saude) <= 1000),
  atualizado_em timestamptz not null default now(),
  primary key (estudio_id, cliente_id),
  foreign key (estudio_id, cliente_id) references cliente (estudio_id, id)
);
alter table cliente_saude enable row level security;
alter table cliente_saude force row level security;
create policy cliente_saude_isolamento on cliente_saude
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update on cliente_saude to app_rls;

-- Funcao de gatilho: tabelas de historico so aceitam insercao (nem o dono do banco altera ou remove linhas).
create function historico_somente_insercao() returns trigger language plpgsql as $$
begin
  raise exception 'historico e somente insercao: % recusado', tg_op using errcode = '42501';
end
$$;

-- Termo de consentimento: texto editavel; cada edicao cria uma NOVA versao (as antigas permanecem).
create table termo_consentimento (
  estudio_id text not null default current_setting('app.estudio_id', true) references estudio(id),
  versao integer not null check (versao >= 1),
  texto text not null check (length(trim(texto)) > 0 and length(texto) <= 5000),
  criado_por text not null,
  criado_em timestamptz not null default now(),
  primary key (estudio_id, versao),
  foreign key (estudio_id, criado_por) references usuario (estudio_id, id)
);
alter table termo_consentimento enable row level security;
alter table termo_consentimento force row level security;
create policy termo_consentimento_isolamento on termo_consentimento
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert on termo_consentimento to app_rls;
create trigger termo_sem_alteracao before update or delete on termo_consentimento
  for each row execute function historico_somente_insercao();
create trigger termo_sem_truncar before truncate on termo_consentimento
  for each statement execute function historico_somente_insercao();

-- Registro de consentimento: cada alteracao ou revogacao e uma nova linha; nada e removido.
-- Duas finalidades separadas: (a) realizar o ensaio e entregar as fotos; (b) portfolio e redes sociais.
create table consentimento_registro (
  id bigserial primary key,
  estudio_id text not null default current_setting('app.estudio_id', true),
  cliente_id text not null,
  autoriza_ensaio boolean not null,
  autoriza_imagem boolean not null,
  termo_versao integer not null,
  registrado_por text not null,
  criado_em timestamptz not null default now(),
  foreign key (estudio_id, cliente_id) references cliente (estudio_id, id),
  foreign key (estudio_id, termo_versao) references termo_consentimento (estudio_id, versao),
  foreign key (estudio_id, registrado_por) references usuario (estudio_id, id)
);
create index consentimento_por_cliente on consentimento_registro (estudio_id, cliente_id, id);
alter table consentimento_registro enable row level security;
alter table consentimento_registro force row level security;
create policy consentimento_registro_isolamento on consentimento_registro
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert on consentimento_registro to app_rls;
grant usage on sequence consentimento_registro_id_seq to app_rls;
create trigger consentimento_sem_alteracao before update or delete on consentimento_registro
  for each row execute function historico_somente_insercao();
create trigger consentimento_sem_truncar before truncate on consentimento_registro
  for each statement execute function historico_somente_insercao();
