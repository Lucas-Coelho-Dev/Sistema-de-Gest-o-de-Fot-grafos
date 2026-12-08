-- G01 (TSK-0053): link temporario da cliente e sessao da cliente (plano galeria.md secoes 3, 4.1 e 11 itens 2-3).
-- O banco guarda so resumos (token_hash, codigo_hash, sessao_cliente.id). O papel app_cliente (0020) NAO recebe UPDATE
-- nem INSERT nestas tabelas: tentativas de codigo, bloqueio, criacao de sessao e ultimo_uso ocorrem so pelas funcoes
-- SECURITY DEFINER abaixo, no padrao de login_buscar (0006): search_path fixo, nomes qualificados, EXECUTE revogado de PUBLIC.
create table galeria_link (
  id text primary key default gen_random_uuid()::text,
  estudio_id text not null default current_setting('app.estudio_id', true),
  galeria_id text not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  codigo_hash text check (codigo_hash is null or codigo_hash ~ '^[0-9a-f]{64}$'),
  tentativas_codigo integer not null default 0 check (tentativas_codigo >= 0),
  bloqueios_total integer not null default 0 check (bloqueios_total >= 0),
  bloqueado_ate timestamptz,
  expira_em timestamptz not null,
  revogado_em timestamptz,
  revogado_por text,
  criado_por text not null,
  criado_em timestamptz not null default now(),
  check (expira_em > criado_em),
  unique (estudio_id, galeria_id, id),
  foreign key (estudio_id, galeria_id) references galeria (estudio_id, id),
  foreign key (estudio_id, criado_por) references usuario (estudio_id, id),
  foreign key (estudio_id, revogado_por) references usuario (estudio_id, id)
);
create index galeria_link_por_galeria on galeria_link (estudio_id, galeria_id);
alter table galeria_link enable row level security;
alter table galeria_link force row level security;
create policy galeria_link_isolamento on galeria_link to app_rls
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update, delete on galeria_link to app_rls;

create table sessao_cliente (
  id text primary key check (id ~ '^[0-9a-f]{64}$'), -- resumo (hash) do token da sessao; o token nunca e guardado
  estudio_id text not null default current_setting('app.estudio_id', true),
  galeria_id text not null,
  link_id text not null,
  aparelho_id text not null check (length(aparelho_id) between 8 and 100),
  canal text not null default 'web' check (canal in ('web', 'app_android', 'app_ios')),
  criada_em timestamptz not null default now(),
  ultimo_uso timestamptz not null default now(),
  expira_em timestamptz not null,
  foreign key (estudio_id, galeria_id, link_id) references galeria_link (estudio_id, galeria_id, id) on delete cascade
);
create index sessao_cliente_por_galeria on sessao_cliente (estudio_id, galeria_id);
alter table sessao_cliente enable row level security;
alter table sessao_cliente force row level security;
create policy sessao_cliente_isolamento on sessao_cliente to app_rls
  using (estudio_id = current_setting('app.estudio_id', true))
  with check (estudio_id = current_setting('app.estudio_id', true));
grant select, insert, update, delete on sessao_cliente to app_rls;

-- 1) Localiza o link pelo RESUMO do token (antes de saber o estudio). "Nao existe", "vencido", "revogado" e galeria
--    nao publicada devolvem o mesmo resultado (nenhuma linha): a resposta ao usuario e uma mensagem unica (L1).
create function galeria_link_localizar(p_token_hash text)
returns table (link_id text, estudio_id text, galeria_id text, exige_codigo boolean, bloqueado_ate timestamptz)
language sql stable security definer set search_path = pg_catalog, public
as $$
  select l.id, l.estudio_id, l.galeria_id, g.exige_codigo, l.bloqueado_ate
  from public.galeria_link l
  join public.galeria g on g.estudio_id = l.estudio_id and g.id = l.galeria_id
  where l.token_hash = p_token_hash
    and l.revogado_em is null and l.expira_em > now()
    and g.estado = 'publicada'
  limit 1
$$;
revoke all on function galeria_link_localizar(text) from public;
grant execute on function galeria_link_localizar(text) to app_rls;

-- 2) Localiza a sessao pelo RESUMO do token de sessao. Confere a cada chamada: sessao nao vencida E link nao
--    revogado e nao vencido (vencer/revogar o link derruba a sessao na hora). Canal e aparelho vem daqui (nunca do corpo).
create function sessao_cliente_localizar(p_id text)
returns table (estudio_id text, galeria_id text, link_id text, aparelho_id text, canal text, expira_em timestamptz)
language sql stable security definer set search_path = pg_catalog, public
as $$
  select s.estudio_id, s.galeria_id, s.link_id, s.aparelho_id, s.canal, s.expira_em
  from public.sessao_cliente s
  join public.galeria_link l on l.estudio_id = s.estudio_id and l.galeria_id = s.galeria_id and l.id = s.link_id
  where s.id = p_id
    and s.expira_em > now()
    and l.revogado_em is null and l.expira_em > now()
  limit 1
$$;
revoke all on function sessao_cliente_localizar(text) from public;
grant execute on function sessao_cliente_localizar(text) to app_rls;

-- 3) Renova o uso da sessao: expira_em = menor entre (agora + validade) e o fim do link (a sessao nunca vive mais que o link).
create function sessao_cliente_tocar(p_id text, p_validade_seg integer)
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
     and l.estudio_id = s.estudio_id and l.galeria_id = s.galeria_id and l.id = s.link_id
     and s.expira_em > now()
     and l.revogado_em is null and l.expira_em > now();
  get diagnostics v_linhas = row_count;
  return v_linhas = 1;
end
$$;
revoke all on function sessao_cliente_tocar(text, integer) from public;
grant execute on function sessao_cliente_tocar(text, integer) to app_rls;

-- 4) Cria a sessao SO depois de token e codigo validos (a funcao confere tudo; o chamador nao e confiado).
--    Contador de tentativas ATOMICO: a linha do link e travada (FOR UPDATE), a tentativa e contada ANTES de comparar e
--    o bloqueio vale ate para o codigo certo. Ao atingir p_max_bloqueios o link e revogado. A comparacao e por
--    resumo duplo (sha256 dos dois valores), sem curto-circuito por caractere. Resultado: 'ok', 'codigo_errado',
--    'bloqueado' ou 'invalido' (link inexistente/vencido/revogado/galeria nao publicada). A sessao expira no maximo junto com o link.
create function sessao_cliente_criar(
  p_token_hash text, p_codigo_hash text, p_sessao_id text, p_aparelho_id text, p_canal text,
  p_validade_seg integer, p_max_tentativas integer, p_bloqueio_seg integer, p_max_bloqueios integer)
returns table (resultado text, estudio_id text, galeria_id text, expira_em timestamptz)
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  v record;
  v_tent integer;
  v_exp timestamptz;
begin
  if p_validade_seg is null or p_validade_seg not between 60 and 7776000
     or p_max_tentativas is null or p_max_tentativas not between 1 and 20
     or p_bloqueio_seg is null or p_bloqueio_seg not between 1 and 86400
     or p_max_bloqueios is null or p_max_bloqueios not between 1 and 20 then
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
    return query select 'invalido'::text, null::text, null::text, null::timestamptz;
    return;
  end if;
  if v.bloq_ate is not null and v.bloq_ate > now() then
    return query select 'bloqueado'::text, null::text, null::text, null::timestamptz;
    return;
  end if;
  if v.exige then
    v_tent := v.tentativas + 1; -- conta ANTES de comparar
    if p_codigo_hash is null or v.cod_hash is null
       or pg_catalog.sha256(pg_catalog.convert_to(p_codigo_hash, 'UTF8')) <> pg_catalog.sha256(pg_catalog.convert_to(v.cod_hash, 'UTF8')) then
      if v_tent >= p_max_tentativas then
        update public.galeria_link l
           set tentativas_codigo = 0,
               bloqueado_ate = now() + make_interval(secs => p_bloqueio_seg),
               bloqueios_total = l.bloqueios_total + 1,
               revogado_em = case when l.bloqueios_total + 1 >= p_max_bloqueios then now() else l.revogado_em end
         where l.id = v.link_id;
        return query select 'bloqueado'::text, null::text, null::text, null::timestamptz;
      else
        update public.galeria_link l set tentativas_codigo = v_tent where l.id = v.link_id;
        return query select 'codigo_errado'::text, null::text, null::text, null::timestamptz;
      end if;
      return;
    end if;
    update public.galeria_link l set tentativas_codigo = 0 where l.id = v.link_id;
  end if;
  v_exp := least(now() + make_interval(secs => p_validade_seg), v.link_expira_em);
  insert into public.sessao_cliente (id, estudio_id, galeria_id, link_id, aparelho_id, canal, expira_em)
  values (p_sessao_id, v.est_id, v.gal_id, v.link_id, p_aparelho_id, p_canal, v_exp);
  return query select 'ok'::text, v.est_id, v.gal_id, v_exp;
end
$$;
revoke all on function sessao_cliente_criar(text, text, text, text, text, integer, integer, integer, integer) from public;
grant execute on function sessao_cliente_criar(text, text, text, text, text, integer, integer, integer, integer) to app_rls;
