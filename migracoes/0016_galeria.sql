-- G01 (TSK-0053): galeria (uma por ensaio, nasce em rascunho). Dados fictícios na Fase 1.
-- previas_expira_em NULL = previas invisiveis para a cliente (as politicas de app_cliente exigem previas_expira_em > now()):
-- quem publica (G06) precisa definir o prazo.
create table galeria (
  id text primary key default gen_random_uuid()::text,
  estudio_id text not null default current_setting('app.estudio_id', true) references estudio(id),
  ensaio_id text not null,
  cliente_id text not null,
  titulo text not null check (length(trim(titulo)) between 1 and 120),
  estado text not null default 'rascunho' check (estado in ('rascunho', 'publicada', 'despublicada', 'encerrada')),
  -- texto da marca d'agua: sem CPF (11 digitos, com ou sem pontuacao) e com tamanho limitado
  texto_marca text not null check (length(trim(texto_marca)) between 1 and 80
    and texto_marca !~ '[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}-?[0-9]{2}'),
  intensidade_marca integer not null default 40 check (intensidade_marca between 1 and 100),
  limite_previas integer not null default 60 check (limite_previas between 1 and 1000),
  limite_finais integer not null default 40 check (limite_finais between 1 and 1000),
  exige_codigo boolean not null default true, -- DEC-0025 D1: codigo de 6 digitos ligado por padrao
  selecao_enviada_em timestamptz,
  entrega_liberada_em timestamptz,
  entrega_liberada_por text,
  entrega_expira_em timestamptz,
  previas_expira_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check ((entrega_liberada_em is null) = (entrega_liberada_por is null)),
  unique (estudio_id, id),
  foreign key (estudio_id, ensaio_id) references ensaio (estudio_id, id),
  foreign key (estudio_id, cliente_id) references cliente (estudio_id, id),
  foreign key (estudio_id, entrega_liberada_por) references usuario (estudio_id, id)
);
-- uma galeria nao encerrada por ensaio
create unique index galeria_uma_ativa_por_ensaio on galeria (estudio_id, ensaio_id) where estado <> 'encerrada';
create index galeria_por_cliente on galeria (estudio_id, cliente_id);
alter table galeria enable row level security;
alter table galeria force row level security;
create policy galeria_isolamento on galeria to app_rls
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update on galeria to app_rls;
