-- US-E1-03 (TSK-0021): configuracao do estudio (WhatsApp, endereco) e modelos de mensagem.
-- estudio_id NOT NULL, preenchido pelo proprio banco a partir do estudio da sessao (nunca vem de formulario).
-- RLS habilitada e FORCADA, uma politica por tabela. O nome do estudio continua na tabela estudio.
create table config_estudio (
  estudio_id text primary key default current_setting('app.estudio_id', true) references estudio(id),
  whatsapp text check (whatsapp is null or whatsapp ~ '^55[0-9]{10,11}$'),
  endereco text check (endereco is null or length(endereco) <= 300),
  atualizado_em timestamptz not null default now()
);
alter table config_estudio enable row level security;
alter table config_estudio force row level security;
create policy config_estudio_isolamento on config_estudio
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update on config_estudio to app_rls;

create table modelo_mensagem (
  estudio_id text not null default current_setting('app.estudio_id', true) references estudio(id),
  tipo text not null check (tipo in ('confirmar', 'lembrar')),
  texto text not null check (length(trim(texto)) > 0 and length(texto) <= 1000),
  atualizado_em timestamptz not null default now(),
  primary key (estudio_id, tipo)
);
alter table modelo_mensagem enable row level security;
alter table modelo_mensagem force row level security;
create policy modelo_mensagem_isolamento on modelo_mensagem
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update on modelo_mensagem to app_rls;
