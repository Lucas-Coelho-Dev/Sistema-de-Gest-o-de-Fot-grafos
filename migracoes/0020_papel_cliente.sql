-- G01 (TSK-0053): papel app_cliente (rotas da cliente, que nao tem login) e suas politicas RLS (plano galeria.md secoes 2, 3 e 11 itens 3-4).
-- Principios: privilegio minimo; TODA politica de app_cliente exige estudio_id E galeria_id (GUCs app.estudio_id e app.galeria_id,
-- definidos pela camada de banco, comGaleria, ANTES de assumir o papel); sem BYPASSRLS; nenhuma politica existente e alterada.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_cliente') then
    create role app_cliente nologin nosuperuser nobypassrls;
  end if;
end
$$;
grant usage on schema public to app_cliente;
revoke all on table schema_migracoes from app_cliente;
revoke create on schema public from app_cliente;

-- Mesmas revogacoes de 0003, 0004 e 0005, agora tambem para app_cliente (RSK-0015/RSK-0016/DEC-0014).
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'pg_catalog'
      and (p.proname ~ '^(query|cursor|table|schema|database)_to_xml'
           or p.prosrc ~ '(query_to_xml|cursor_to_xml|table_to_xml|schema_to_xml|database_to_xml|ts_stat|tsquery_rewrite_query|set_config)'
           or p.proname ~ '(_to_xml|^ts_stat$|^ts_rewrite$|^set_config$|^dblink)')
  loop
    execute format('revoke execute on function %s from public', f.assinatura);
    execute format('revoke execute on function %s from app_cliente', f.assinatura);
  end loop;
end
$$;
do $$
declare
  l record;
begin
  execute format('revoke temporary on database %I from public', current_database());
  execute format('revoke temporary on database %I from app_cliente', current_database());
  for l in select lanname from pg_language where lanpltrusted loop
    execute format('revoke usage on language %I from public', l.lanname);
    execute format('revoke usage on language %I from app_cliente', l.lanname);
  end loop;
end
$$;

-- Defesa em profundidade nas tabelas que NAO sao da galeria (cliente, saude, consentimento, ensaio, usuario, sessao,
-- auditoria, estudio, config...): alem de nao ter GRANT, app_cliente recebe politica RESTRITIVA que nega tudo.
-- (As politicas existentes nao tem TO e valem para PUBLIC; uma politica restritiva e combinada por AND, entao so aperta.)
do $$
declare
  t record;
begin
  for t in
    select c.relname as nome
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
      and c.relname not in ('galeria', 'foto', 'objeto', 'galeria_link', 'sessao_cliente', 'favorito', 'selecao_envio', 'acesso_galeria')
  loop
    execute format('create policy %I on %I as restrictive for all to app_cliente using (false) with check (false)',
      t.nome || '_nega_app_cliente', t.nome);
  end loop;
end
$$;

-- galeria: so a linha da galeria atual e publicada. Colunas internas ficam ocultas (ensaio_id, cliente_id, exige_codigo, entrega_liberada_por).
create policy galeria_cliente_leitura on galeria for select to app_cliente
  using (estudio_id = current_setting('app.estudio_id', true)
    and id = current_setting('app.galeria_id', true)
    and estado = 'publicada');
grant select (id, estudio_id, titulo, estado, texto_marca, intensidade_marca, limite_previas, limite_finais,
  selecao_enviada_em, entrega_liberada_em, entrega_expira_em, previas_expira_em, criado_em) on galeria to app_cliente;

-- foto: galeria atual, publicada e com previas dentro do prazo. semente_marca fica oculta (grant por coluna).
create policy foto_cliente_leitura on foto for select to app_cliente
  using (estudio_id = current_setting('app.estudio_id', true)
    and galeria_id = current_setting('app.galeria_id', true)
    and estado = 'pronta'
    and exists (select 1 from galeria g
      where g.estudio_id = foto.estudio_id and g.id = foto.galeria_id
        and g.estado = 'publicada' and g.previas_expira_em > now()));
grant select (id, estudio_id, galeria_id, ordem, nome_exibicao, largura, altura, estado, entregue, criado_em) on foto to app_cliente;

-- objeto: mesma regra da foto; variante 'alta' SO depois da liberacao, antes de entrega_expira_em e para foto entregue
-- (protecao da alta tambem na 2a camada). sha256, bytes_reservados e excluir_apos ficam ocultos.
create policy objeto_cliente_leitura on objeto for select to app_cliente
  using (estudio_id = current_setting('app.estudio_id', true)
    and galeria_id = current_setting('app.galeria_id', true)
    and estado = 'gravado'
    and exists (select 1 from galeria g
      where g.estudio_id = objeto.estudio_id and g.id = objeto.galeria_id
        and g.estado = 'publicada' and g.previas_expira_em > now()
        and (objeto.variante <> 'alta'
          or (g.entrega_liberada_em is not null and g.entrega_liberada_em <= now() and g.entrega_expira_em > now())))
    and exists (select 1 from foto f
      where f.estudio_id = objeto.estudio_id and f.galeria_id = objeto.galeria_id and f.id = objeto.foto_id
        and (objeto.variante <> 'alta' or f.entregue)));
grant select (id, estudio_id, galeria_id, foto_id, variante, bytes, estado, criado_em) on objeto to app_cliente;

-- link e sessao: so leitura da propria galeria, sem os resumos (token_hash, codigo_hash, sessao_cliente.id).
-- Nenhum INSERT/UPDATE/DELETE: tudo passa pelas funcoes SECURITY DEFINER da 0018.
create policy galeria_link_cliente_leitura on galeria_link for select to app_cliente
  using (estudio_id = current_setting('app.estudio_id', true) and galeria_id = current_setting('app.galeria_id', true));
grant select (id, estudio_id, galeria_id, expira_em, revogado_em) on galeria_link to app_cliente;

create policy sessao_cliente_cliente_leitura on sessao_cliente for select to app_cliente
  using (estudio_id = current_setting('app.estudio_id', true) and galeria_id = current_setting('app.galeria_id', true));
grant select (estudio_id, galeria_id, link_id, aparelho_id, canal, criada_em, ultimo_uso, expira_em) on sessao_cliente to app_cliente;

-- favorito: ler, favoritar e desfavoritar na propria galeria, enquanto a selecao nao foi enviada.
create policy favorito_cliente_leitura on favorito for select to app_cliente
  using (estudio_id = current_setting('app.estudio_id', true) and galeria_id = current_setting('app.galeria_id', true));
create policy favorito_cliente_insercao on favorito for insert to app_cliente
  with check (estudio_id = current_setting('app.estudio_id', true)
    and galeria_id = current_setting('app.galeria_id', true)
    and not exists (select 1 from selecao_envio s where s.estudio_id = favorito.estudio_id and s.galeria_id = favorito.galeria_id)
    and exists (select 1 from foto f where f.estudio_id = favorito.estudio_id and f.galeria_id = favorito.galeria_id and f.id = favorito.foto_id));
create policy favorito_cliente_remocao on favorito for delete to app_cliente
  using (estudio_id = current_setting('app.estudio_id', true)
    and galeria_id = current_setting('app.galeria_id', true)
    and not exists (select 1 from selecao_envio s where s.estudio_id = favorito.estudio_id and s.galeria_id = favorito.galeria_id));
grant select, insert, delete on favorito to app_cliente;

-- selecao_envio: uma vez por galeria (chave primaria), imutavel (gatilho de 0019).
create policy selecao_envio_cliente_leitura on selecao_envio for select to app_cliente
  using (estudio_id = current_setting('app.estudio_id', true) and galeria_id = current_setting('app.galeria_id', true));
create policy selecao_envio_cliente_insercao on selecao_envio for insert to app_cliente
  with check (estudio_id = current_setting('app.estudio_id', true)
    and galeria_id = current_setting('app.galeria_id', true)
    and exists (select 1 from galeria g where g.estudio_id = selecao_envio.estudio_id and g.id = selecao_envio.galeria_id));
grant select, insert on selecao_envio to app_cliente;

-- acesso_galeria: so INSERT (sem SELECT, UPDATE, DELETE) na propria galeria publicada.
create policy acesso_galeria_cliente_insercao on acesso_galeria for insert to app_cliente
  with check (estudio_id = current_setting('app.estudio_id', true)
    and galeria_id = current_setting('app.galeria_id', true)
    and exists (select 1 from galeria g where g.estudio_id = acesso_galeria.estudio_id and g.id = acesso_galeria.galeria_id));
grant insert on acesso_galeria to app_cliente;
grant usage on sequence acesso_galeria_id_seq to app_cliente;

-- Funcoes SECURITY DEFINER que a cliente pode chamar DENTRO de comGaleria (reconferir a sessao a cada leitura de arquivo).
grant execute on function sessao_cliente_localizar(text) to app_cliente;
grant execute on function sessao_cliente_tocar(text, integer) to app_cliente;
