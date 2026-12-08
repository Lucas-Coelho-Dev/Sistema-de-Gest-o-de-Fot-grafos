-- US-E1-09 (TSK-0027): prazo (em dias) para o Inicio destacar ensaios "Aguardando sinal" ha mais tempo que isso. Padrao 3; a fotografa ajusta.
-- Nao altera RLS nem permissoes de config_estudio.
alter table config_estudio add column prazo_sinal_dias integer not null default 3 check (prazo_sinal_dias between 1 and 60);
