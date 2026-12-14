-- TSK-0072 (item 2): varredura de arquivos orfaos. Orfao = objeto ja 'excluido' no banco cujo arquivo ainda existe no armazenamento
-- (a exclusao do arquivo falhou DEPOIS do commit). A varredura global so DESCOBRE quais estudios tem objetos excluidos; quem confere e apaga
-- e sempre comEstudio(estudio) (RLS do estudio). Funcao SECURITY DEFINER minima, search_path fixo, EXECUTE so para app_rls, so devolve ids de estudio.
create function objeto_estudios_com_excluidos()
returns table (estudio_id text)
language sql stable security definer set search_path = pg_catalog, public
as $$
  select distinct o.estudio_id from public.objeto o where o.estado = 'excluido'
$$;
revoke all on function objeto_estudios_com_excluidos() from public;
grant execute on function objeto_estudios_com_excluidos() to app_rls;
