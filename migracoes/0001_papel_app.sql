-- Papel sem privilegio usado em toda consulta de dados (RLS vale para ele).
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_rls') then
    create role app_rls nologin nosuperuser nobypassrls;
  end if;
end
$$;
grant usage on schema public to app_rls;
