-- RSK-0015: funcoes nativas que executam SQL em texto (query_to_xml, cursor_to_xml e afins) contornam a lista
-- de bloqueio por texto. Retira EXECUTE de PUBLIC e de app_rls (o dono/superusuario das migracoes mantem).
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'pg_catalog'
      and p.proname ~ '^(query|cursor|table|schema|database)_to_xml'
  loop
    execute format('revoke execute on function %s from public', f.assinatura);
    execute format('revoke execute on function %s from app_rls', f.assinatura);
  end loop;
end
$$;
