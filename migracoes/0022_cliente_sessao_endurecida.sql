-- G07 (TSK-0059): endurece as funcoes da cliente (pendencias da revisao G01 e plano galeria.md secao 11, itens 1-3).
-- 1) sessao_cliente_criar passa a ter os limites FIXOS no banco (5 erros por bloqueio, 3 bloqueios revogam o link, bloqueio de 60 s a 24 h):
--    o chamador so informa a duracao do bloqueio, e dentro desses limites. Devolve tambem o estudio/galeria nas falhas de codigo
--    (a rota registra 'codigo_errado') e diferencia 'bloqueou' (este erro acionou o bloqueio) de 'bloqueado' (ja estava bloqueado).
-- 2) A rota da cliente (dentro de comGaleria) passa a conferir a sessao pela GALERIA DA TRANSACAO (app.estudio_id e app.galeria_id,
--    fixados pela camada de banco), nao por um id entregue pelo chamador: um id de sessao de outra galeria nunca e devolvido nem renovado.
--    As funcoes antigas de 1 argumento continuam, mas so para app_rls (descoberta da sessao pelo cookie, antes de saber a galeria).
-- 3) sessao_cliente_encerrar: apaga uma sessao pelo resumo do token (troca de sessao no mesmo aparelho).
drop function sessao_cliente_criar(text, text, text, text, text, integer, integer, integer, integer);

create function sessao_cliente_criar(
  p_token_hash text, p_codigo_hash text, p_sessao_id text, p_aparelho_id text, p_canal text,
  p_validade_seg integer, p_bloqueio_seg integer)
returns table (resultado text, estudio_id text, galeria_id text, expira_em timestamptz, bloqueio_fim timestamptz)
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  c_max_tentativas constant integer := 5;
  c_max_bloqueios constant integer := 3;
  v record;
  v_tent integer;
  v_exp timestamptz;
  v_fim timestamptz;
begin
  if p_validade_seg is null or p_validade_seg not between 60 and 7776000
     or p_bloqueio_seg is null or p_bloqueio_seg not between 60 and 86400 then
    raise exception 'parametros invalidos' using errcode = '22023';
  end if;
  select l.id as link_id, l.estudio_id as est_id, l.galeria_id as gal_id, l.codigo_hash as cod_hash,
         l.tentativas_codigo as tentativas, l.bloqueado_ate as bloq_ate, l.bloqueios_total as bloqueios,
         l.expira_em as link_expira_em, g.exige_codigo as exige
    into v
    from public.galeria_link l
    join public.galeria g on g.estudio_id = l.estudio_id and g.id = l.galeria_id
   where l.token_hash = p_token_hash
     and l.revogado_em is null and l.expira_em > now()
     and g.estado = 'publicada'
   for update of l;
  if not found then
    return query select 'invalido'::text, null::text, null::text, null::timestamptz, null::timestamptz;
    return;
  end if;
  if v.bloq_ate is not null and v.bloq_ate > now() then
    return query select 'bloqueado'::text, v.est_id, v.gal_id, null::timestamptz, v.bloq_ate;
    return;
  end if;
  if v.exige then
    v_tent := v.tentativas + 1; -- conta ANTES de comparar
    if p_codigo_hash is null or v.cod_hash is null
       or pg_catalog.sha256(pg_catalog.convert_to(p_codigo_hash, 'UTF8')) <> pg_catalog.sha256(pg_catalog.convert_to(v.cod_hash, 'UTF8')) then
      if v_tent >= c_max_tentativas then
        v_fim := now() + make_interval(secs => p_bloqueio_seg);
        update public.galeria_link l
           set tentativas_codigo = 0,
               bloqueado_ate = v_fim,
               bloqueios_total = l.bloqueios_total + 1,
               revogado_em = case when l.bloqueios_total + 1 >= c_max_bloqueios then now() else l.revogado_em end
         where l.id = v.link_id;
        return query select 'bloqueou'::text, v.est_id, v.gal_id, null::timestamptz, v_fim;
      else
        update public.galeria_link l set tentativas_codigo = v_tent where l.id = v.link_id;
        return query select 'codigo_errado'::text, v.est_id, v.gal_id, null::timestamptz, null::timestamptz;
      end if;
      return;
    end if;
    update public.galeria_link l set tentativas_codigo = 0 where l.id = v.link_id;
  end if;
  v_exp := least(now() + make_interval(secs => p_validade_seg), v.link_expira_em);
  insert into public.sessao_cliente (id, estudio_id, galeria_id, link_id, aparelho_id, canal, expira_em)
  values (p_sessao_id, v.est_id, v.gal_id, v.link_id, p_aparelho_id, p_canal, v_exp);
  return query select 'ok'::text, v.est_id, v.gal_id, v_exp, null::timestamptz;
end
$$;
revoke all on function sessao_cliente_criar(text, text, text, text, text, integer, integer) from public;
grant execute on function sessao_cliente_criar(text, text, text, text, text, integer, integer) to app_rls;

-- Conferencia da sessao DENTRO de comGaleria: a galeria vem dos GUCs da transacao (fixados antes da troca de papel).
create function sessao_cliente_da_galeria(p_id text)
returns table (estudio_id text, galeria_id text, link_id text, aparelho_id text, canal text, expira_em timestamptz)
language sql stable security definer set search_path = pg_catalog, public
as $$
  select s.estudio_id, s.galeria_id, s.link_id, s.aparelho_id, s.canal, s.expira_em
  from public.sessao_cliente s
  join public.galeria_link l on l.estudio_id = s.estudio_id and l.galeria_id = s.galeria_id and l.id = s.link_id
  where s.id = p_id
    and s.estudio_id = pg_catalog.current_setting('app.estudio_id', true)
    and s.galeria_id = pg_catalog.current_setting('app.galeria_id', true)
    and s.expira_em > now()
    and l.revogado_em is null and l.expira_em > now()
  limit 1
$$;
revoke all on function sessao_cliente_da_galeria(text) from public;
grant execute on function sessao_cliente_da_galeria(text) to app_cliente;

create function sessao_cliente_renovar(p_id text, p_validade_seg integer)
returns boolean
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_linhas integer;
begin
  if p_validade_seg is null or p_validade_seg not between 60 and 7776000 then
    raise exception 'validade da sessao invalida' using errcode = '22023';
  end if;
  update public.sessao_cliente s
     set ultimo_uso = now(),
         expira_em = least(now() + make_interval(secs => p_validade_seg), l.expira_em)
    from public.galeria_link l
   where s.id = p_id
     and s.estudio_id = pg_catalog.current_setting('app.estudio_id', true)
     and s.galeria_id = pg_catalog.current_setting('app.galeria_id', true)
     and l.estudio_id = s.estudio_id and l.galeria_id = s.galeria_id and l.id = s.link_id
     and s.expira_em > now()
     and l.revogado_em is null and l.expira_em > now();
  get diagnostics v_linhas = row_count;
  return v_linhas = 1;
end
$$;
revoke all on function sessao_cliente_renovar(text, integer) from public;
grant execute on function sessao_cliente_renovar(text, integer) to app_cliente;

-- As funcoes de 1 argumento deixam de ser executaveis dentro de comGaleria (a rota usa as versoes acima).
revoke execute on function sessao_cliente_localizar(text) from app_cliente;
revoke execute on function sessao_cliente_tocar(text, integer) from app_cliente;

create function sessao_cliente_encerrar(p_id text)
returns boolean
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_linhas integer;
begin
  delete from public.sessao_cliente s where s.id = p_id;
  get diagnostics v_linhas = row_count;
  return v_linhas = 1;
end
$$;
revoke all on function sessao_cliente_encerrar(text) from public;
grant execute on function sessao_cliente_encerrar(text) to app_rls;
