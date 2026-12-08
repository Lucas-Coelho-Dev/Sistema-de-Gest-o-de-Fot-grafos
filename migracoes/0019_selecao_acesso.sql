-- G01 (TSK-0053): favoritos, selecao enviada e registro de acessos. SEM coluna de IP.
create table favorito (
  estudio_id text not null default current_setting('app.estudio_id', true),
  galeria_id text not null,
  foto_id text not null,
  criado_em timestamptz not null default now(),
  primary key (estudio_id, galeria_id, foto_id),
  foreign key (estudio_id, galeria_id, foto_id) references foto (estudio_id, galeria_id, id)
);
alter table favorito enable row level security;
alter table favorito force row level security;
create policy favorito_isolamento on favorito to app_rls
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select on favorito to app_rls;

-- Selecao enviada: uma por galeria, imutavel (lista congelada).
create table selecao_envio (
  estudio_id text not null default current_setting('app.estudio_id', true),
  galeria_id text not null,
  enviada_em timestamptz not null default now(),
  total integer not null check (total >= 0),
  lista_congelada jsonb not null,
  primary key (estudio_id, galeria_id),
  foreign key (estudio_id, galeria_id) references galeria (estudio_id, id)
);
alter table selecao_envio enable row level security;
alter table selecao_envio force row level security;
create policy selecao_envio_isolamento on selecao_envio to app_rls
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select on selecao_envio to app_rls;
create trigger selecao_envio_sem_alteracao before update or delete on selecao_envio
  for each row execute function historico_somente_insercao();
create trigger selecao_envio_sem_truncar before truncate on selecao_envio
  for each statement execute function historico_somente_insercao();

-- Registro de acessos: SOMENTE INSERCAO. Duas travas: (1) nenhum papel de dados tem UPDATE/DELETE/TRUNCATE;
-- (2) gatilhos recusam UPDATE/DELETE/TRUNCATE ate para o dono do banco. Tipos print_detectado/gravacao_detectada e
-- canais app_* ja sao aceitos pelo banco (preparacao do app), mas nenhuma rota web os grava.
create table acesso_galeria (
  id bigserial primary key,
  estudio_id text not null default current_setting('app.estudio_id', true),
  galeria_id text not null,
  tipo text not null check (tipo in ('abriu_link', 'codigo_errado', 'viu_galeria', 'abriu_foto', 'favoritou', 'desfavoritou',
    'enviou_selecao', 'baixou_alta', 'print_detectado', 'gravacao_detectada')),
  canal text not null default 'web' check (canal in ('web', 'app_android', 'app_ios')),
  aparelho_id text not null check (length(aparelho_id) between 8 and 100),
  tipo_aparelho text not null default 'desconhecido' check (tipo_aparelho in ('celular', 'tablet', 'computador', 'desconhecido')),
  foto_id text,
  criado_em timestamptz not null default now(),
  foreign key (estudio_id, galeria_id) references galeria (estudio_id, id),
  foreign key (estudio_id, galeria_id, foto_id) references foto (estudio_id, galeria_id, id)
);
create index acesso_galeria_por_galeria on acesso_galeria (estudio_id, galeria_id, id);
alter table acesso_galeria enable row level security;
alter table acesso_galeria force row level security;
create policy acesso_galeria_leitura on acesso_galeria for select to app_rls
  using (estudio_id = current_setting('app.estudio_id', true));
grant select on acesso_galeria to app_rls;
create trigger acesso_galeria_sem_alteracao before update or delete on acesso_galeria
  for each row execute function historico_somente_insercao();
create trigger acesso_galeria_sem_truncar before truncate on acesso_galeria
  for each statement execute function historico_somente_insercao();
