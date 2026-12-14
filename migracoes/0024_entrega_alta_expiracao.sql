-- G12 (TSK-0064) entrega final em alta + G13 (TSK-0065) expiracao e exclusao por prazo. Nenhuma politica existente e alterada ou afrouxada:
-- a protecao da alta do app_cliente (0020: galeria publicada + liberada + dentro do prazo + foto entregue) continua exatamente como esta.

-- 1) Liberacao manual (DEC-0025 D3): a fotografa confirma "pagamento conferido". Quem/quando ja vao em entrega_liberada_por/_em e na auditoria.
alter table galeria add column entrega_pagamento_conferido boolean not null default false;
-- Quantas vezes o prazo foi prorrogado (cada prorrogacao tambem vai para a auditoria, com quem, quando e o prazo antigo e o novo).
alter table galeria add column entrega_prorrogacoes integer not null default 0 check (entrega_prorrogacoes >= 0);

-- 2) Substituir a alta pela versao editada: o objeto novo nasce 'reservado' apontando para o antigo (substitui_id) e so troca de lugar,
--    na MESMA transacao, quando o arquivo termina de ser gravado. Enquanto a troca nao acontece, o objeto novo nao e visivel para a cliente
--    (as politicas do app_cliente exigem estado 'gravado'; a coluna nova nem tem GRANT para o app_cliente).
alter table objeto add column substitui_id text references objeto (id);
alter table objeto add constraint objeto_substitui_so_alta check (substitui_id is null or variante = 'alta');
drop index objeto_uma_variante_por_foto;
create unique index objeto_uma_variante_por_foto on objeto (foto_id, variante) where estado <> 'excluido' and substitui_id is null;
create unique index objeto_uma_substituicao_por_foto on objeto (foto_id) where substitui_id is not null and estado <> 'excluido';

-- 3) Expiracao (G13). A VARREDURA GLOBAL so DESCOBRE quais estudios tem trabalho; quem apaga e sempre comEstudio(estudio) (RLS do estudio),
--    com estudio_id E galeria_id conferidos em cada comando. Funcoes SECURITY DEFINER minimas, search_path fixo, EXECUTE so para app_rls.
create function expiracao_estudios_pendentes(p_agora timestamptz, p_horas_envio integer)
returns table (estudio_id text)
language sql stable security definer set search_path = pg_catalog, public
as $$
  select g.estudio_id from public.galeria g
   where (g.entrega_expira_em is not null and g.entrega_expira_em <= p_agora
          and exists (select 1 from public.objeto o where o.estudio_id = g.estudio_id and o.galeria_id = g.id and o.variante = 'alta' and o.estado = 'gravado'))
      or (g.previas_expira_em is not null and g.previas_expira_em <= p_agora
          and exists (select 1 from public.objeto o where o.estudio_id = g.estudio_id and o.galeria_id = g.id and o.variante <> 'alta' and o.estado = 'gravado'))
  union
  select l.estudio_id from public.galeria_link l join public.galeria g on g.estudio_id = l.estudio_id and g.id = l.galeria_id
   where l.revogado_em is null and g.previas_expira_em is not null and g.previas_expira_em <= p_agora
  union
  select f.estudio_id from public.foto f
   where f.estado = 'enviando' and f.criado_em < p_agora - make_interval(hours => p_horas_envio)
  union
  select o.estudio_id from public.objeto o
   where o.substitui_id is not null and o.estado = 'reservado' and o.criado_em < p_agora - make_interval(hours => p_horas_envio)
$$;
revoke all on function expiracao_estudios_pendentes(timestamptz, integer) from public;
grant execute on function expiracao_estudios_pendentes(timestamptz, integer) to app_rls;

-- Sessoes da cliente vencidas (varredura global, pendencia da G04/G07/G11). Vencida = expira_em passou; apagar nao muda nada para a cliente
-- (a sessao vencida ja nao vale em lugar nenhum). Em simulacao so conta. Devolve quantas foram (ou seriam) apagadas, em lote limitado.
create function sessao_cliente_varrer_vencidas(p_agora timestamptz, p_limite integer, p_simular boolean)
returns integer
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_n integer;
begin
  if p_limite is null or p_limite not between 1 and 100000 then
    raise exception 'limite invalido' using errcode = '22023';
  end if;
  if p_simular then
    select count(*)::integer into v_n from (select 1 from public.sessao_cliente s where s.expira_em <= p_agora limit p_limite) x;
    return v_n;
  end if;
  with alvo as (select s.id from public.sessao_cliente s where s.expira_em <= p_agora order by s.expira_em limit p_limite),
       apagadas as (delete from public.sessao_cliente s using alvo where s.id = alvo.id returning 1)
  select count(*)::integer into v_n from apagadas;
  return v_n;
end
$$;
revoke all on function sessao_cliente_varrer_vencidas(timestamptz, integer, boolean) from public;
grant execute on function sessao_cliente_varrer_vencidas(timestamptz, integer, boolean) to app_rls;
