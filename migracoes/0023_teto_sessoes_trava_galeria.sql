-- G08b (TSK-0071) + G11 (TSK-0063): teto de sessoes ativas por link, tipo de aparelho na sessao e trava da linha da galeria.
--
-- 1) TETO DE SESSOES POR LINK, FIXO NO BANCO (como os limites de tentativas da 0022): no maximo 10 sessoes ativas por link. Acima disso,
--    sessao_cliente_criar devolve 'teto_sessoes' e NADA e criado. O numero 10 e MAIOR que o limiar do alerta de aparelhos da fotografa
--    (padrao 5, no maximo 9 por configuracao): o alerta aparece ANTES da recusa, dando tempo de revogar o link ou gerar um novo.
--    Motivo do 10: uma cliente real usa ate 2 ou 3 aparelhos (celular, computador, tablet); 10 deixa folga para a familia olhar junto
--    e ainda limita o dano de um link repassado (cada sessao tem limites proprios de eventos; o total por link tambem e limitado na rota).
--    O aparelho que reabre o link substitui a propria sessao (p_substitui_id) e por isso nao consome uma vaga nova.
-- 2) LIMPEZA das sessoes vencidas DO PROPRIO LINK, feita junto da criacao (escopo restrito a este link; sessao vencida ja nao vale em lugar nenhum).
--    A varredura global de sessoes vencidas fica para a G13 (expiracao por prazo).
-- 3) tipo_aparelho na sessao (celular, tablet, computador, desconhecido), classificado pelo servidor a partir do navegador; o texto do
--    navegador (User-Agent) NAO e guardado. Nenhuma coluna de IP em nenhuma tabela.
-- 4) galeria_travar_cliente(): trava (SELECT ... FOR UPDATE) a linha da galeria da transacao. app_cliente nao tem UPDATE em galeria
--    (FOR UPDATE exigiria), entao a trava vai por funcao SECURITY DEFINER que usa so os GUCs da transacao (nunca um id do chamador).
alter table sessao_cliente add column tipo_aparelho text not null default 'desconhecido'
  check (tipo_aparelho in ('celular', 'tablet', 'computador', 'desconhecido'));

drop function sessao_cliente_criar(text, text, text, text, text, integer, integer);

create function sessao_cliente_criar(
  p_token_hash text, p_codigo_hash text, p_sessao_id text, p_aparelho_id text, p_canal text,
  p_validade_seg integer, p_bloqueio_seg integer,
  p_tipo_aparelho text default 'desconhecido', p_substitui_id text default null)
returns table (resultado text, estudio_id text, galeria_id text, expira_em timestamptz, bloqueio_fim timestamptz)
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  c_max_tentativas constant integer := 5;
  c_max_bloqueios constant integer := 3;
  c_max_sessoes constant integer := 10; -- teto de sessoes ativas por link (maior que o limiar do alerta de aparelhos)
  v record;
  v_tent integer;
  v_exp timestamptz;
  v_fim timestamptz;
  v_ativas integer;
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
  -- limpeza das sessoes vencidas DESTE link (a linha do link esta travada: nao ha corrida com outra troca)
  delete from public.sessao_cliente s where s.link_id = v.link_id and s.expira_em <= now();
  -- teto: sessoes ativas deste link, sem contar a que este aparelho vai substituir
  select count(*) into v_ativas
    from public.sessao_cliente s
   where s.link_id = v.link_id and s.expira_em > now() and s.id is distinct from p_substitui_id;
  if v_ativas >= c_max_sessoes then
    return query select 'teto_sessoes'::text, v.est_id, v.gal_id, null::timestamptz, null::timestamptz;
    return;
  end if;
  if p_substitui_id is not null then
    delete from public.sessao_cliente s where s.id = p_substitui_id and s.link_id = v.link_id;
  end if;
  v_exp := least(now() + make_interval(secs => p_validade_seg), v.link_expira_em);
  insert into public.sessao_cliente (id, estudio_id, galeria_id, link_id, aparelho_id, canal, tipo_aparelho, expira_em)
  values (p_sessao_id, v.est_id, v.gal_id, v.link_id, p_aparelho_id, p_canal, p_tipo_aparelho, v_exp);
  return query select 'ok'::text, v.est_id, v.gal_id, v_exp, null::timestamptz;
end
$$;
revoke all on function sessao_cliente_criar(text, text, text, text, text, integer, integer, text, text) from public;
grant execute on function sessao_cliente_criar(text, text, text, text, text, integer, integer, text, text) to app_rls;

-- Conferencia da sessao dentro de comGaleria: agora tambem devolve o tipo de aparelho (gravado nos registros de acesso).
drop function sessao_cliente_da_galeria(text);
create function sessao_cliente_da_galeria(p_id text)
returns table (estudio_id text, galeria_id text, link_id text, aparelho_id text, canal text, expira_em timestamptz, tipo_aparelho text)
language sql stable security definer set search_path = pg_catalog, public
as $$
  select s.estudio_id, s.galeria_id, s.link_id, s.aparelho_id, s.canal, s.expira_em, s.tipo_aparelho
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

-- Trava da linha da galeria da transacao (favoritar e enviar selecao: contar e gravar sem corrida). Devolve false se a cliente nao a enxerga
-- (galeria nao publicada ou com as previas vencidas); nunca recebe id do chamador.
create function galeria_travar_cliente()
returns boolean
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_id text;
begin
  select g.id into v_id
    from public.galeria g
   where g.estudio_id = pg_catalog.current_setting('app.estudio_id', true)
     and g.id = pg_catalog.current_setting('app.galeria_id', true)
     and g.estado = 'publicada' and g.previas_expira_em > now()
   for update;
  return v_id is not null;
end
$$;
revoke all on function galeria_travar_cliente() from public;
grant execute on function galeria_travar_cliente() to app_cliente;
