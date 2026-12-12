// Galerias do painel (G03/G06, TSK-0055/TSK-0058; plano galeria.md secoes 3, 5 e 11). Somente APIs Web.
// Regras: uma galeria NAO ENCERRADA por ensaio (indice unico + checagem com mensagem clara); nasce 'rascunho'; texto da marca
// sem CPF e com limite de tamanho (padrao = nome da cliente + codigo do ensaio); limites 60 previas / 40 finais configuraveis;
// auditoria de criacao, edicao, publicacao e despublicacao. Todo acesso por comEstudio com o estudio da SESSAO.
import type { Banco, ExecutorSql } from "./banco.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { idValido } from "./clientes.ts";
import { lerCota, situacaoCota } from "./cota.ts";
import { textoLinha, type Resultado } from "./validacao.ts";

export const PADRAO_LIMITE_PREVIAS = 60;
export const PADRAO_LIMITE_FINAIS = 40;
export const PADRAO_INTENSIDADE = 40;
export const PADRAO_PREVIAS_DIAS = 90;
export const MAX_TEXTO_MARCA = 80;
export const MAX_TITULO = 120;

export const ESTADOS_GALERIA = [["rascunho", "Rascunho"], ["publicada", "Publicada"], ["despublicada", "Despublicada"], ["encerrada", "Encerrada"]] as const;
export const rotuloEstado = (e: string) => ESTADOS_GALERIA.find(([k]) => k === e)?.[1] ?? e;

/** Codigo curto do ensaio (6 caracteres do identificador, maiusculos). Aparece na ficha do ensaio e no texto padrao da marca. */
export const codigoEnsaio = (ensaioId: string): string => ensaioId.replace(/-/g, "").slice(0, 6).toUpperCase();

/** Padrao do texto da marca: "<nome da cliente> · #<codigo do ensaio>", cortando o nome para caber em 80 caracteres. */
export function textoMarcaPadrao(nomeCliente: string, ensaioId: string): string {
  const sufixo = ` · #${codigoEnsaio(ensaioId)}`;
  const nome = nomeCliente.replace(/\s+/g, " ").trim().slice(0, MAX_TEXTO_MARCA - sufixo.length).trim();
  const t = `${nome}${sufixo}`;
  return validarTextoMarca(t).ok ? t : `#${codigoEnsaio(ensaioId)}`;
}

const CPF = /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/;

/**
 * Texto da marca d'agua. Recusa: vazio, mais de 80 caracteres, caracteres de controle, padrao de CPF (com ou sem pontuacao) e
 * qualquer texto com 11 ou mais digitos no total (CPF disfarcado com espacos, telefone com DDD).
 */
export function validarTextoMarca(bruto: unknown): Resultado<string> {
  const r = textoLinha(bruto, "Texto da marca", MAX_TEXTO_MARCA);
  if (!r.ok) return r;
  if (r.valor === "") return { ok: false, erro: "Texto da marca: escreva o texto que aparecerá sobre as fotos." };
  if (CPF.test(r.valor) || (r.valor.match(/\d/g) ?? []).length >= 11) {
    return { ok: false, erro: "Texto da marca: não use CPF, telefone ou número de documento. Use o nome da cliente e o código do ensaio." };
  }
  return r;
}

export interface DadosGaleria {
  titulo: string; texto_marca: string; intensidade_marca: number; limite_previas: number; limite_finais: number; previas_dias: number; exige_codigo: boolean;
}
export type EntradaGaleria = Record<string, string | undefined>;
export const CAMPOS_GALERIA = ["titulo", "texto_marca", "intensidade", "limite_previas", "limite_finais", "previas_dias", "exige_codigo"] as const;
export type ValidacaoGaleria = { ok: true; valor: DadosGaleria } | { ok: false; erros: Record<string, string> };

function inteiroEntre(bruto: string | undefined, rotulo: string, min: number, max: number, padrao: number, erros: Record<string, string>, campo: string): number {
  const t = (bruto ?? "").trim();
  if (t === "") return padrao;
  if (!/^\d{1,5}$/.test(t) || Number(t) < min || Number(t) > max) { erros[campo] = `${rotulo}: use um número inteiro de ${min} a ${max}.`; return padrao; }
  return Number(t);
}

/** Campos do formulario: titulo, texto_marca, intensidade (1-100), limite_previas, limite_finais, previas_dias, exige_codigo ("1"). */
export function validarGaleria(e: EntradaGaleria): ValidacaoGaleria {
  const erros: Record<string, string> = {};
  const t = textoLinha(e.titulo, "Nome da galeria", MAX_TITULO);
  if (!t.ok) erros.titulo = t.erro; else if (t.valor === "") erros.titulo = "Nome da galeria: dê um nome à galeria.";
  const m = validarTextoMarca(e.texto_marca);
  if (!m.ok) erros.texto_marca = m.erro;
  const intensidade = inteiroEntre(e.intensidade, "Intensidade da marca", 1, 100, PADRAO_INTENSIDADE, erros, "intensidade");
  const previas = inteiroEntre(e.limite_previas, "Limite de prévias", 1, 1000, PADRAO_LIMITE_PREVIAS, erros, "limite_previas");
  const finais = inteiroEntre(e.limite_finais, "Limite de fotos finais", 1, 1000, PADRAO_LIMITE_FINAIS, erros, "limite_finais");
  const dias = inteiroEntre(e.previas_dias, "Prévias disponíveis por (dias)", 1, 365, PADRAO_PREVIAS_DIAS, erros, "previas_dias");
  if (Object.keys(erros).length > 0 || !t.ok || !m.ok) return { ok: false, erros };
  return { ok: true, valor: { titulo: t.valor, texto_marca: m.valor, intensidade_marca: intensidade, limite_previas: previas, limite_finais: finais, previas_dias: dias, exige_codigo: e.exige_codigo === "1" } };
}

// ---------------------------------------------------------------------------------------------------------------------
export interface ResumoGaleria { id: string; titulo: string; estado: string; cliente_nome: string; fotos: number; criado_em: Date | string; ensaio_id: string }
export interface Galeria extends DadosGaleria {
  id: string; estado: string; ensaio_id: string; cliente_id: string; cliente_nome: string; ensaio_tipo: string; ensaio_inicio: Date | string;
  selecao_enviada_em: Date | string | null; entrega_liberada_em: Date | string | null; entrega_expira_em: Date | string | null;
  previas_expira_em: Date | string | null; criado_em: Date | string; fotos: number;
}

export async function listarGalerias(banco: Banco, estudioId: string): Promise<ResumoGaleria[]> {
  return banco.comEstudio(estudioId, (tx) => tx.consultar<ResumoGaleria>(
    `select g.id, g.titulo, g.estado, g.ensaio_id, g.criado_em, c.nome as cliente_nome,
            (select count(*)::int from foto f where f.galeria_id = g.id and f.estado = 'pronta') as fotos
       from galeria g join cliente c on c.id = g.cliente_id
      order by g.criado_em desc, g.id limit 500`));
}

export async function obterGaleriaTx(tx: ExecutorSql, id: string): Promise<Galeria | null> {
  if (!idValido(id)) return null;
  const [g] = await tx.consultar<Galeria>(
    `select g.id, g.estado, g.ensaio_id, g.cliente_id, c.nome as cliente_nome, e.tipo as ensaio_tipo, e.inicio as ensaio_inicio,
            g.titulo, g.texto_marca, g.intensidade_marca, g.limite_previas, g.limite_finais, g.previas_dias, g.exige_codigo,
            g.selecao_enviada_em, g.entrega_liberada_em, g.entrega_expira_em, g.previas_expira_em, g.criado_em,
            (select count(*)::int from foto f where f.galeria_id = g.id and f.estado = 'pronta') as fotos
       from galeria g join cliente c on c.id = g.cliente_id join ensaio e on e.id = g.ensaio_id where g.id = $1`, [id]);
  return g ?? null;
}

export async function obterGaleria(banco: Banco, estudioId: string, id: string): Promise<Galeria | null> {
  if (!idValido(id)) return null;
  return banco.comEstudio(estudioId, (tx) => obterGaleriaTx(tx, id));
}

/** Galeria nao encerrada de um ensaio do estudio da sessao (ou null). */
export async function galeriaDoEnsaio(banco: Banco, estudioId: string, ensaioId: string): Promise<{ id: string; estado: string } | null> {
  if (!idValido(ensaioId)) return null;
  return banco.comEstudio(estudioId, async (tx) => (await tx.consultar<{ id: string; estado: string }>(
    "select id, estado from galeria where ensaio_id = $1 and estado <> 'encerrada'", [ensaioId]))[0] ?? null);
}

export interface EnsaioParaGaleria { id: string; cliente_nome: string; tipo: string; inicio: Date | string }

/** Ensaios do estudio ainda sem galeria ativa (os cancelados ficam de fora). */
export async function ensaiosSemGaleria(banco: Banco, estudioId: string): Promise<EnsaioParaGaleria[]> {
  return banco.comEstudio(estudioId, (tx) => tx.consultar<EnsaioParaGaleria>(
    `select e.id, c.nome as cliente_nome, e.tipo, e.inicio from ensaio e join cliente c on c.id = e.cliente_id
      where e.status <> 'cancelado' and not exists (select 1 from galeria g where g.ensaio_id = e.id and g.estado <> 'encerrada')
      order by e.inicio desc limit 100`));
}

export async function obterEnsaioParaGaleria(banco: Banco, estudioId: string, ensaioId: string): Promise<(EnsaioParaGaleria & { cliente_id: string }) | null> {
  if (!idValido(ensaioId)) return null;
  return banco.comEstudio(estudioId, async (tx) => (await tx.consultar<EnsaioParaGaleria & { cliente_id: string }>(
    "select e.id, e.cliente_id, c.nome as cliente_nome, e.tipo, e.inicio from ensaio e join cliente c on c.id = e.cliente_id where e.id = $1", [ensaioId]))[0] ?? null);
}

export type ResultadoCriarGaleria =
  | { tipo: "ok"; id: string }
  | { tipo: "ja_existe"; id: string; estado: string }
  | { tipo: "ensaio_inexistente" }
  | { tipo: "cota_cheia"; mensagem: string };

export const MENSAGEM_JA_EXISTE = "Este ensaio já tem uma galeria em andamento. Cada ensaio tem uma galeria por vez: abra a existente ou encerre-a antes de criar outra.";

/** Cria a galeria (estado 'rascunho') para um ensaio do estudio da sessao. Recusa se o ensaio ja tem galeria nao encerrada. */
export async function criarGaleria(banco: Banco, estudioId: string, usuarioId: string, ensaioId: string, v: DadosGaleria): Promise<ResultadoCriarGaleria> {
  if (!idValido(ensaioId)) return { tipo: "ensaio_inexistente" };
  try {
    return await banco.comEstudio(estudioId, async (tx): Promise<ResultadoCriarGaleria> => {
      const [e] = await tx.consultar<{ id: string; cliente_id: string }>("select id, cliente_id from ensaio where id = $1", [ensaioId]);
      if (!e) return { tipo: "ensaio_inexistente" };
      const [ativa] = await tx.consultar<{ id: string; estado: string }>("select id, estado from galeria where ensaio_id = $1 and estado <> 'encerrada'", [ensaioId]);
      if (ativa) return { tipo: "ja_existe", id: ativa.id, estado: ativa.estado };
      const cota = await lerCota(tx);
      if (cota) { const s = situacaoCota(cota); if (s.nivel === "cheia") return { tipo: "cota_cheia", mensagem: s.mensagem }; }
      const [g] = await tx.consultar<{ id: string }>(
        `insert into galeria(ensaio_id, cliente_id, titulo, texto_marca, intensidade_marca, limite_previas, limite_finais, previas_dias, exige_codigo)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [e.id, e.cliente_id, v.titulo, v.texto_marca, v.intensidade_marca, v.limite_previas, v.limite_finais, v.previas_dias, v.exige_codigo]);
      await registrarAuditoria(tx, { estudioId, usuarioId, acao: "galeria_criada", entidade: "galeria", entidadeId: g.id, detalhes: { campos: [...CAMPOS_GALERIA] } });
      return { tipo: "ok", id: g.id };
    });
  } catch (e) {
    // corrida entre duas criacoes: o indice unico (uma galeria nao encerrada por ensaio) e a ultima palavra
    if (/galeria_uma_ativa_por_ensaio|duplicate key|unique/i.test((e as Error).message)) {
      const g = await galeriaDoEnsaio(banco, estudioId, ensaioId);
      if (g) return { tipo: "ja_existe", id: g.id, estado: g.estado };
    }
    throw e;
  }
}

export type ResultadoEditarGaleria = { tipo: "ok"; alterados: string[]; linksRevogados: number } | { tipo: "nao_encontrada" } | { tipo: "encerrada" } | { tipo: "erro"; erros: Record<string, string> };

/** Edita a configuracao. Os limites nao podem ficar abaixo do que ja foi enviado. Auditoria so com os NOMES dos campos alterados. */
export async function editarGaleria(banco: Banco, estudioId: string, usuarioId: string, id: string, v: DadosGaleria): Promise<ResultadoEditarGaleria> {
  if (!idValido(id)) return { tipo: "nao_encontrada" };
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoEditarGaleria> => {
    const g = await obterGaleriaTx(tx, id);
    if (!g) return { tipo: "nao_encontrada" };
    if (g.estado === "encerrada") return { tipo: "encerrada" };
    const [{ n }] = await tx.consultar<{ n: number }>("select count(*)::int as n from foto where galeria_id = $1 and estado in ('enviando', 'pronta')", [id]);
    if (v.limite_previas < n) return { tipo: "erro", erros: { limite_previas: `Limite de prévias: já existem ${n} fotos nesta galeria; use ${n} ou mais.` } };
    const alterados: string[] = [];
    const dif = (campo: string, antes: unknown, depois: unknown) => { if (antes !== depois) alterados.push(campo); };
    dif("titulo", g.titulo, v.titulo); dif("texto_marca", g.texto_marca, v.texto_marca); dif("intensidade_marca", g.intensidade_marca, v.intensidade_marca);
    dif("limite_previas", g.limite_previas, v.limite_previas); dif("limite_finais", g.limite_finais, v.limite_finais);
    dif("previas_dias", g.previas_dias, v.previas_dias); dif("exige_codigo", g.exige_codigo, v.exige_codigo);
    await tx.executar(
      `update galeria set titulo = $2, texto_marca = $3, intensidade_marca = $4, limite_previas = $5, limite_finais = $6, previas_dias = $7, exige_codigo = $8, atualizado_em = now() where id = $1`,
      [id, v.titulo, v.texto_marca, v.intensidade_marca, v.limite_previas, v.limite_finais, v.previas_dias, v.exige_codigo]);
    // Trocar a exigencia do codigo muda a regra de entrada: o link ativo foi gerado com a regra ANTIGA (com ou sem resumo do codigo). Revoga-o
    // (as sessoes dele caem junto, pois a sessao e conferida com o link a cada chamada); a fotografa gera um link novo, ja com a regra nova.
    let linksRevogados = 0;
    if (g.exige_codigo !== v.exige_codigo) {
      const r = await tx.consultar<{ id: string }>(
        "update galeria_link set revogado_em = now(), revogado_por = $2 where galeria_id = $1 and revogado_em is null and expira_em > now() returning id", [id, usuarioId]);
      linksRevogados = r.length;
    }
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "galeria_editada", entidade: "galeria", entidadeId: id, detalhes: { campos: alterados, links_revogados: linksRevogados } });
    return { tipo: "ok", alterados, linksRevogados };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
export interface FotoDaGaleria { id: string; ordem: number; nome_exibicao: string; largura: number; altura: number; estado: string; miniatura_id: string | null; previa_id: string | null }

/** Fotos da galeria com o id do objeto de miniatura e de previa (so os GRAVADOS). A alta nunca e listada aqui. */
export async function listarFotosTx(tx: ExecutorSql, galeriaId: string, somenteProntas: boolean): Promise<FotoDaGaleria[]> {
  return tx.consultar<FotoDaGaleria>(
    `select f.id, f.ordem, f.nome_exibicao, f.largura, f.altura, f.estado,
            (select o.id from objeto o where o.foto_id = f.id and o.variante = 'miniatura' and o.estado = 'gravado') as miniatura_id,
            (select o.id from objeto o where o.foto_id = f.id and o.variante = 'previa' and o.estado = 'gravado') as previa_id
       from foto f where f.galeria_id = $1 and (f.estado = 'pronta' or (not $2::boolean and f.estado in ('enviando', 'falhou')))
      order by f.ordem, f.id`, [galeriaId, somenteProntas]);
}

export type ResultadoPublicar =
  | { tipo: "ok"; previasExpiraEm: Date | string }
  | { tipo: "nao_encontrada" } | { tipo: "estado_invalido"; estado: string } | { tipo: "sem_foto" } | { tipo: "nome_nao_confere" };

const normalizarNome = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");

/**
 * Publica a galeria: exige >= 1 foto PRONTA e a confirmacao com o NOME DA CLIENTE digitado. Define previas_expira_em (agora + previas_dias),
 * sempre MAIOR que entrega_expira_em (as politicas de app_cliente exigem previas_expira_em > now()). Auditoria 'galeria_publicada'.
 */
export async function publicarGaleria(banco: Banco, estudioId: string, usuarioId: string, id: string, nomeDigitado: string): Promise<ResultadoPublicar> {
  if (!idValido(id)) return { tipo: "nao_encontrada" };
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoPublicar> => {
    const g = await obterGaleriaTx(tx, id);
    if (!g) return { tipo: "nao_encontrada" };
    if (g.estado !== "rascunho" && g.estado !== "despublicada") return { tipo: "estado_invalido", estado: g.estado };
    if (g.fotos < 1) return { tipo: "sem_foto" };
    if (normalizarNome(nomeDigitado) !== normalizarNome(g.cliente_nome)) return { tipo: "nome_nao_confere" };
    const [r] = await tx.consultar<{ previas_expira_em: Date | string }>(
      `update galeria set estado = 'publicada', atualizado_em = now(),
         previas_expira_em = greatest(now() + make_interval(days => previas_dias), coalesce(entrega_expira_em, now()) + interval '1 day')
       where id = $1 returning previas_expira_em`, [id]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "galeria_publicada", entidade: "galeria", entidadeId: id, detalhes: { de: g.estado, para: "publicada", fotos: g.fotos } });
    return { tipo: "ok", previasExpiraEm: r.previas_expira_em };
  });
}

export type ResultadoDespublicar = { tipo: "ok" } | { tipo: "nao_encontrada" } | { tipo: "estado_invalido"; estado: string };

export async function despublicarGaleria(banco: Banco, estudioId: string, usuarioId: string, id: string): Promise<ResultadoDespublicar> {
  if (!idValido(id)) return { tipo: "nao_encontrada" };
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoDespublicar> => {
    const [g] = await tx.consultar<{ estado: string }>("select estado from galeria where id = $1", [id]);
    if (!g) return { tipo: "nao_encontrada" };
    if (g.estado !== "publicada") return { tipo: "estado_invalido", estado: g.estado };
    await tx.executar("update galeria set estado = 'despublicada', atualizado_em = now() where id = $1", [id]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "galeria_despublicada", entidade: "galeria", entidadeId: id, detalhes: { de: "publicada", para: "despublicada" } });
    return { tipo: "ok" };
  });
}
