-- G01 (TSK-0053): foto e objeto (arquivo: alta/previa/miniatura). DELETE nao e concedido: exclusao = estado.
create table foto (
  id text primary key default gen_random_uuid()::text,
  estudio_id text not null default current_setting('app.estudio_id', true),
  galeria_id text not null,
  ordem integer not null default 0,
  nome_exibicao text not null check (length(trim(nome_exibicao)) between 1 and 200),
  largura integer not null check (largura > 0),
  altura integer not null check (altura > 0),
  semente_marca integer not null,
  estado text not null default 'enviando' check (estado in ('enviando', 'pronta', 'falhou', 'excluida')),
  entregue boolean not null default false,
  criado_em timestamptz not null default now(),
  unique (estudio_id, galeria_id, id),
  foreign key (estudio_id, galeria_id) references galeria (estudio_id, id)
);
create index foto_por_galeria on foto (estudio_id, galeria_id, ordem);
alter table foto enable row level security;
alter table foto force row level security;
create policy foto_isolamento on foto to app_rls
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update on foto to app_rls;

-- objeto.id = chave aleatoria do arquivo (UUID minusculo, validado tambem aqui: caminho so com dados do banco)
create table objeto (
  id text primary key default gen_random_uuid()::text
    check (id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  estudio_id text not null default current_setting('app.estudio_id', true),
  galeria_id text not null,
  foto_id text not null,
  variante text not null check (variante in ('alta', 'previa', 'miniatura')),
  bytes_reservados bigint not null check (bytes_reservados > 0),
  bytes bigint check (bytes is null or bytes >= 0),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  estado text not null default 'reservado' check (estado in ('reservado', 'gravado', 'excluido')),
  excluir_apos timestamptz,
  criado_em timestamptz not null default now(),
  check (estado <> 'gravado' or (bytes is not null and sha256 is not null)),
  foreign key (estudio_id, galeria_id, foto_id) references foto (estudio_id, galeria_id, id)
);
create unique index objeto_uma_variante_por_foto on objeto (foto_id, variante) where estado <> 'excluido';
create index objeto_por_galeria on objeto (estudio_id, galeria_id);
alter table objeto enable row level security;
alter table objeto force row level security;
create policy objeto_isolamento on objeto to app_rls
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update on objeto to app_rls;
