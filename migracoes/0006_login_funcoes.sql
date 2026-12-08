-- US-E1-01 (TSK-0020): login por e-mail ANTES de saber o estudio, sem desligar a RLS.
-- Duas funcoes SECURITY DEFINER minimas e auditaveis. Rodam com os privilegios de quem aplica a migracao
-- (superusuario no PGlite, que ignora a RLS) e devolvem so as colunas indispensaveis, no maximo 1 linha.
-- search_path fixo (pg_catalog, public) e nomes qualificados: impedem sequestro por objetos de mesmo nome.
-- EXECUTE somente para app_rls; revogado de PUBLIC.

create function login_buscar(p_email text)
returns table (usuario_id text, estudio_id text, senha_hash text, ativo boolean, tentativas_falhas integer, bloqueado_ate timestamptz)
language sql stable security definer set search_path = pg_catalog, public
as $$
  select u.id, u.estudio_id, u.senha_hash, u.ativo, u.tentativas_falhas, u.bloqueado_ate
  from public.usuario u
  where lower(u.email) = lower(p_email)
  limit 1
$$;
revoke all on function login_buscar(text) from public;
grant execute on function login_buscar(text) to app_rls;

-- Sessao: o cookie traz um token; o banco guarda so o resumo (sessao.id). Para saber de qual estudio e a sessao
-- antes de abrir a transacao do estudio, a aplicacao chama esta funcao com o RESUMO do token (segredo equivalente).
create function sessao_localizar(p_id text)
returns table (usuario_id text, estudio_id text)
language sql stable security definer set search_path = pg_catalog, public
as $$
  select s.usuario_id, s.estudio_id
  from public.sessao s
  where s.id = p_id
  limit 1
$$;
revoke all on function sessao_localizar(text) from public;
grant execute on function sessao_localizar(text) to app_rls;
