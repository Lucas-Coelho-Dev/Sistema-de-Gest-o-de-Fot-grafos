-- DEC-0014: endurecimento final do papel app_rls. Sem tabelas temporarias e sem criar funcoes/blocos anonimos
-- em linguagens confiaveis (plpgsql, sql). Funcoes e gatilhos ja existentes continuam funcionando
-- (USAGE na linguagem e exigido so para CRIAR funcao / executar DO).
do $$
declare
  l record;
begin
  execute format('revoke temporary on database %I from public', current_database());
  execute format('revoke temporary on database %I from app_rls', current_database());
  -- so linguagens confiaveis aceitam GRANT/REVOKE; as nao confiaveis (c, internal) ja sao so de superusuario
  for l in select lanname from pg_language where lanpltrusted loop
    execute format('revoke usage on language %I from public', l.lanname);
    execute format('revoke usage on language %I from app_rls', l.lanname);
  end loop;
end
$$;
