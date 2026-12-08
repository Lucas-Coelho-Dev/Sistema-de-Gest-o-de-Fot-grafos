-- RSK-0015 (classe do problema): app_rls nao pode alterar configuracao nem executar SQL em texto por funcao.
-- Revoga EXECUTE de PUBLIC e app_rls em: set_config (todas as assinaturas), ts_stat (todas), ts_rewrite(tsquery,text)
-- e qualquer funcao do pg_catalog cujo codigo interno execute SQL dinamico (SPI): *_to_xml*, ts_stat*, tsquery_rewrite_query.
-- O estudio passa a ser definido pela camada de banco (superusuario) ANTES de assumir o papel app_rls.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'pg_catalog'
      and (p.prosrc ~ '(query_to_xml|cursor_to_xml|table_to_xml|schema_to_xml|database_to_xml|ts_stat|tsquery_rewrite_query|set_config)'
           or p.proname ~ '(_to_xml|^ts_stat$|^ts_rewrite$|^set_config$|^dblink)')
  loop
    execute format('revoke execute on function %s from public', f.assinatura);
    execute format('revoke execute on function %s from app_rls', f.assinatura);
  end loop;
end
$$;
