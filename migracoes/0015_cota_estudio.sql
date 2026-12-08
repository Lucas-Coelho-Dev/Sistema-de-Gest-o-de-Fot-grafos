-- G01 (TSK-0053), plano galeria.md secao 3: cota de armazenamento por estudio.
-- Parametros (cota_base_bytes, excedente_bytes, avisos) so por comando de administracao (acesso privilegiado, como as
-- migracoes): app_rls NAO tem INSERT e so atualiza as colunas de uso (grant por coluna). app_cliente (0020) nao tem acesso.
create table cota_estudio (
  estudio_id text primary key references estudio(id),
  cota_base_bytes bigint not null check (cota_base_bytes >= 0),
  excedente_bytes bigint not null default 0 check (excedente_bytes >= 0),
  aviso_1_pct integer not null default 80 check (aviso_1_pct between 1 and 100),
  aviso_2_pct integer not null default 95 check (aviso_2_pct between 1 and 100),
  usado_bytes bigint not null default 0 check (usado_bytes >= 0),
  reservado_bytes bigint not null default 0 check (reservado_bytes >= 0),
  atualizado_em timestamptz not null default now(),
  check (aviso_1_pct < aviso_2_pct),
  check (usado_bytes + reservado_bytes <= cota_base_bytes + excedente_bytes)
);
alter table cota_estudio enable row level security;
alter table cota_estudio force row level security;
-- "to app_rls" explicito: politica sem TO vale para PUBLIC e, por serem permissivas (OR), liberaria outros papeis.
create policy cota_estudio_isolamento on cota_estudio to app_rls
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select on cota_estudio to app_rls;
grant update (usado_bytes, reservado_bytes, atualizado_em) on cota_estudio to app_rls;
