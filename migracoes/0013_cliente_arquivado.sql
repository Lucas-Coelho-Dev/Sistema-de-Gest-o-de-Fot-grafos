-- US-E1-06 (TSK-0024): arquivar cliente esconde da lista sem apagar. Nao altera RLS nem permissoes (app_rls ja tem UPDATE em cliente).
alter table cliente add column arquivado_em timestamptz;
create index cliente_ativos_por_nome on cliente (estudio_id, lower(nome)) where arquivado_em is null;
