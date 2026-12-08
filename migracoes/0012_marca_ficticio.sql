-- F1-E1-19 (TSK-0030, regra T6): marca de dado ficticio. A semente grava true; todo dado criado pelas telas fica false (real).
-- A semente se recusa a rodar se existir qualquer linha false nestas tabelas. Nao altera RLS nem permissoes existentes.
alter table estudio add column ficticio boolean not null default false;
alter table usuario add column ficticio boolean not null default false;
alter table cliente add column ficticio boolean not null default false;
alter table ensaio add column ficticio boolean not null default false;
