-- G03/G04 (TSK-0055/TSK-0056): parametros que faltavam e cota padrao para todo estudio. Nenhuma politica existente e alterada.
-- (1) Limite por arquivo: parametro de ADMINISTRACAO (como cota_base_bytes): app_rls so tem UPDATE nas colunas de uso (0015), entao
--     nao consegue altera-lo. Padrao 60 MiB.
alter table cota_estudio add column limite_arquivo_bytes bigint not null default 62914560
  check (limite_arquivo_bytes between 1048576 and 1073741824);

-- (2) Prazo (em dias) em que as previas ficam disponiveis apos publicar. A publicacao (G06) usa este valor para definir
--     previas_expira_em (as politicas de app_cliente exigem previas_expira_em > now()).
alter table galeria add column previas_dias integer not null default 90 check (previas_dias between 1 and 365);

-- (3) Todo estudio tem cota: padrao 10 GiB + 1 GiB de excedente (plano 09, secao 4.6). Estudios existentes recebem na hora; os novos,
--     por gatilho no INSERT de estudio. O gatilho e SECURITY DEFINER (search_path fixo) porque app_rls NAO tem INSERT em cota_estudio
--     (parametros so por administracao): a funcao so cria a linha PADRAO do estudio recem-criado; nao e chamavel diretamente (e funcao de gatilho)
--     e nao altera cota existente (on conflict do nothing).
insert into cota_estudio (estudio_id, cota_base_bytes, excedente_bytes)
select e.id, 10737418240, 1073741824 from estudio e
on conflict (estudio_id) do nothing;

create function cota_padrao_novo_estudio() returns trigger
language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  insert into public.cota_estudio (estudio_id, cota_base_bytes, excedente_bytes)
  values (new.id, 10737418240, 1073741824)
  on conflict (estudio_id) do nothing;
  return new;
end
$$;
revoke all on function cota_padrao_novo_estudio() from public;
create trigger estudio_cota_padrao after insert on estudio for each row execute function cota_padrao_novo_estudio();
