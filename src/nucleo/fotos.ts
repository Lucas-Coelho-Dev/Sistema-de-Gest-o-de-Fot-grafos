// Envio de fotos em lote (G05, TSK-0057): reserva de cota ANTES do envio, tres arquivos por foto (alta, previa, miniatura),
// conclusao e desistencia. Somente APIs Web. Todo acesso por comEstudio com o estudio da SESSAO.
// Limites por VARIANTE (plano galeria.md secao 11 item 6): previa com lado maior <= 2048 px e <= 600 000 bytes; miniatura com lado
// maior <= 400 px e <= 60 000 bytes; alta com limite proprio (limite por arquivo da cota, 60 MB por padrao) e sem limite de pixels.
import type { Banco, ExecutorSql } from "./banco.ts";
import type { ArmazenamentoObjetos } from "./armazenamento.ts";
import { confirmarUso, devolverUso, lerCota, liberarReserva, reservarCota } from "./cota.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { idValido } from "./clientes.ts";
import { textoLinha } from "./validacao.ts";
import { excluirComTentativas } from "./orfaos.ts";

export const LADO_MAXIMO_PREVIA = 2048;
export const LADO_MAXIMO_MINIATURA = 400;
export const PREVIA_MAX_BYTES = 600_000;
export const MINIATURA_MAX_BYTES = 60_000;
export type VarianteEnvio = "alta" | "previa" | "miniatura";
export const VARIANTES_ENVIO: readonly VarianteEnvio[] = ["alta", "previa", "miniatura"];

export interface PedidoFoto {
  nome: string; largura: number; altura: number; semente: number;
  bytes: { alta: number; previa: number; miniatura: number };
}
export interface ErroEnvio { ok: false; status: number; erro: string; mensagem: string }

const inteiro = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max ? v : null;

/** Valida o corpo JSON do pedido de reserva. `limiteArquivo` vem da cota do estudio (nunca do pedido). */
export function validarPedidoFoto(corpo: unknown, limiteArquivo: number): { ok: true; valor: PedidoFoto } | ErroEnvio {
  const ruim = (mensagem: string, status = 400, erro = "pedido_invalido"): ErroEnvio => ({ ok: false, status, erro, mensagem });
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) return ruim("Pedido inválido.");
  const c = corpo as Record<string, unknown>;
  const nome = textoLinha(typeof c.nome === "string" ? c.nome.replace(/^.*[\\/]/, "") : "", "Nome do arquivo", 200);
  if (!nome.ok || nome.valor === "") return ruim("Nome do arquivo inválido.");
  const largura = inteiro(c.largura, 1, LADO_MAXIMO_PREVIA);
  const altura = inteiro(c.altura, 1, LADO_MAXIMO_PREVIA);
  if (largura === null || altura === null) return ruim(`A prévia deve ter no máximo ${LADO_MAXIMO_PREVIA} pixels no lado maior.`, 422, "previa_dimensoes");
  const semente = inteiro(c.semente, 0, 2 ** 31 - 1);
  if (semente === null) return ruim("Semente da marca inválida.");
  const b = typeof c.bytes === "object" && c.bytes !== null ? (c.bytes as Record<string, unknown>) : {};
  const alta = inteiro(b.alta, 1, 2 ** 40);
  const previa = inteiro(b.previa, 1, 2 ** 40);
  const miniatura = inteiro(b.miniatura, 1, 2 ** 40);
  if (alta === null || previa === null || miniatura === null) return ruim("Tamanhos dos arquivos inválidos.");
  if (alta > limiteArquivo) return ruim(`A foto tem ${(alta / 1024 ** 2).toFixed(1).replace(".", ",")} MB e o limite por arquivo é ${Math.floor(limiteArquivo / 1024 ** 2)} MB.`, 413, "arquivo_grande");
  if (previa > PREVIA_MAX_BYTES) return ruim("A prévia ficou grande demais (limite de 0,6 MB).", 413, "previa_grande");
  if (miniatura > MINIATURA_MAX_BYTES) return ruim("A miniatura ficou grande demais (limite de 60 KB).", 413, "miniatura_grande");
  return { ok: true, valor: { nome: nome.valor, largura, altura, semente, bytes: { alta, previa, miniatura } } };
}

/** Envios que ficaram 'enviando' por mais de 2 horas sao considerados abandonados: a reserva volta para a cota. */
export const HORAS_ENVIO_ABANDONADO = 2;

/** Libera a reserva/uso de uma foto ('enviando' -> 'falhou'; exclusao pela fotografa -> 'excluida') e a marca. G13: exportada para a varredura de reservas abandonadas. Devolve os objetos a apagar do armazenamento (gravados e reservados, pois um PUT em andamento pode ter gravado; depois do commit; excluir de arquivo inexistente e inofensivo). */
export async function abandonarFotoTx(tx: ExecutorSql, fotoId: string, estadoFinal: "falhou" | "excluida" = "falhou"): Promise<string[]> {
  const apagar: string[] = [];
  const objetos = await tx.consultar<{ id: string; estado: string; bytes: number | string | null; bytes_reservados: number | string }>(
    "select id, estado, bytes, bytes_reservados from objeto where foto_id = $1 and estado <> 'excluido'", [fotoId]);
  for (const o of objetos) {
    if (o.estado === "reservado") { await liberarReserva(tx, Number(o.bytes_reservados)); apagar.push(o.id); } // um PUT em andamento pode ja ter gravado o arquivo
    else if (o.estado === "gravado") { await devolverUso(tx, Number(o.bytes ?? 0)); apagar.push(o.id); }
    await tx.executar("update objeto set estado = 'excluido' where id = $1", [o.id]);
  }
  await tx.executar("update foto set estado = $2 where id = $1", [fotoId, estadoFinal]);
  return apagar;
}

export type ResultadoReservaFoto =
  | { ok: true; fotoId: string; objetos: Record<VarianteEnvio, { id: string; bytes: number }> }
  | ErroEnvio;

/** Reserva a cota (soma dos tres arquivos, de forma atomica) e cria a foto 'enviando' com os tres objetos 'reservado'. */
export async function reservarFoto(banco: Banco, estudioId: string, galeriaId: string, corpo: unknown, armazenamento?: ArmazenamentoObjetos): Promise<ResultadoReservaFoto | { ok: false; status: 404; erro: "nao_encontrada"; mensagem: string }> {
  if (!idValido(galeriaId)) return { ok: false, status: 404, erro: "nao_encontrada", mensagem: "Galeria não encontrada." };
  const apagar: string[] = [];
  const resultado = await banco.comEstudio(estudioId, async (tx) => {
    const [g] = await tx.consultar<{ estado: string; limite_previas: number }>("select estado, limite_previas from galeria where id = $1", [galeriaId]);
    if (!g) return { ok: false as const, status: 404 as const, erro: "nao_encontrada" as const, mensagem: "Galeria não encontrada." };
    if (g.estado === "encerrada") return { ok: false as const, status: 409, erro: "galeria_encerrada", mensagem: "Esta galeria está encerrada e não aceita novas fotos." };
    const cota = await lerCota(tx);
    if (!cota) return { ok: false as const, status: 409, erro: "sem_cota", mensagem: "O estúdio não tem cota de armazenamento configurada. Fale com o administrador." };
    const v = validarPedidoFoto(corpo, cota.limiteArquivo);
    if (!v.ok) return v;
    const p = v.valor;
    const abandonadas = await tx.consultar<{ id: string }>(
      "select id from foto where galeria_id = $1 and estado = 'enviando' and criado_em < now() - make_interval(hours => $2::int)", [galeriaId, HORAS_ENVIO_ABANDONADO]);
    for (const a of abandonadas) apagar.push(...(await abandonarFotoTx(tx, a.id)));
    const [{ n, maximo }] = await tx.consultar<{ n: number; maximo: number }>(
      "select count(*)::int as n, coalesce(max(ordem), 0)::int as maximo from foto where galeria_id = $1 and estado in ('enviando', 'pronta')", [galeriaId]);
    if (n >= g.limite_previas) return { ok: false as const, status: 409, erro: "limite_fotos", mensagem: `Esta galeria já tem ${n} fotos e o limite é ${g.limite_previas}. Aumente o limite na configuração da galeria ou remova fotos.` };
    const total = p.bytes.alta + p.bytes.previa + p.bytes.miniatura;
    const r = await reservarCota(tx, total);
    if (!r.ok) return { ok: false as const, status: 409, erro: r.motivo, mensagem: r.mensagem };
    const [f] = await tx.consultar<{ id: string }>(
      "insert into foto(galeria_id, ordem, nome_exibicao, largura, altura, semente_marca, estado) values ($1, $2, $3, $4, $5, $6, 'enviando') returning id",
      [galeriaId, maximo + 1, p.nome, p.largura, p.altura, p.semente]);
    const objetos = {} as Record<VarianteEnvio, { id: string; bytes: number }>;
    for (const variante of VARIANTES_ENVIO) {
      const [o] = await tx.consultar<{ id: string }>(
        "insert into objeto(galeria_id, foto_id, variante, bytes_reservados) values ($1, $2, $3, $4) returning id", [galeriaId, f.id, variante, p.bytes[variante]]);
      objetos[variante] = { id: o.id, bytes: p.bytes[variante] };
    }
    return { ok: true as const, fotoId: f.id, objetos };
  });
  if (armazenamento) for (const id of apagar) await excluirComTentativas(armazenamento, id);
  return resultado;
}

export interface ObjetoParaEnvio { objeto_id: string; estado: string; bytes_reservados: number | string; foto_largura: number; foto_altura: number; foto_estado: string; galeria_estado: string }

/** Objeto (foto x variante) da galeria do estudio da sessao; null se nao existe ou e de outro estudio/galeria. */
export async function localizarObjetoEnvio(tx: ExecutorSql, galeriaId: string, fotoId: string, variante: VarianteEnvio): Promise<ObjetoParaEnvio | null> {
  if (!idValido(galeriaId) || !idValido(fotoId)) return null;
  const [o] = await tx.consultar<ObjetoParaEnvio>(
    `select o.id as objeto_id, o.estado, o.bytes_reservados, f.largura as foto_largura, f.altura as foto_altura, f.estado as foto_estado, g.estado as galeria_estado
       from objeto o join foto f on f.id = o.foto_id and f.galeria_id = o.galeria_id join galeria g on g.id = o.galeria_id
      where o.galeria_id = $1 and o.foto_id = $2 and o.variante = $3 and o.estado <> 'excluido' and o.substitui_id is null`, [galeriaId, fotoId, variante]);
  return o ?? null;
}

/** Arquivo gravado no armazenamento: troca a reserva pelo tamanho real (so se o objeto ainda estava 'reservado'). */
export async function registrarGravacao(banco: Banco, estudioId: string, objetoId: string, bytes: number, sha256: string): Promise<boolean> {
  return banco.comEstudio(estudioId, async (tx) => {
    const [o] = await tx.consultar<{ bytes_reservados: number | string }>(
      "update objeto set estado = 'gravado', bytes = $2, sha256 = $3 where id = $1 and estado = 'reservado' returning bytes_reservados", [objetoId, bytes, sha256]);
    if (!o) return false;
    await confirmarUso(tx, Number(o.bytes_reservados), bytes);
    return true;
  });
}

export type ResultadoConcluir = { tipo: "ok"; prontas: number } | { tipo: "nao_encontrada" } | { tipo: "incompleta"; faltam: VarianteEnvio[] };

/** A foto vira 'pronta' so com os tres arquivos gravados. */
export async function concluirFoto(banco: Banco, estudioId: string, galeriaId: string, fotoId: string): Promise<ResultadoConcluir> {
  if (!idValido(galeriaId) || !idValido(fotoId)) return { tipo: "nao_encontrada" };
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoConcluir> => {
    const [f] = await tx.consultar<{ estado: string }>("select estado from foto where id = $1 and galeria_id = $2", [fotoId, galeriaId]);
    if (!f || f.estado === "excluida") return { tipo: "nao_encontrada" };
    const gravados = await tx.consultar<{ variante: VarianteEnvio }>("select variante from objeto where foto_id = $1 and estado = 'gravado'", [fotoId]);
    const faltam = VARIANTES_ENVIO.filter((v) => !gravados.some((g) => g.variante === v));
    if (faltam.length > 0) return { tipo: "incompleta", faltam };
    await tx.executar("update foto set estado = 'pronta' where id = $1 and estado in ('enviando', 'falhou')", [fotoId]);
    const [{ n }] = await tx.consultar<{ n: number }>("select count(*)::int as n from foto where galeria_id = $1 and estado = 'pronta'", [galeriaId]);
    return { tipo: "ok", prontas: n };
  });
}

/** Desistencia/falha definitiva: libera a reserva, apaga o que ja foi gravado (devolvendo o espaco) e marca a foto 'falhou'. */
export async function falharFoto(banco: Banco, estudioId: string, galeriaId: string, fotoId: string, armazenamento: ArmazenamentoObjetos | undefined): Promise<boolean> {
  if (!idValido(galeriaId) || !idValido(fotoId)) return false;
  let apagar: string[] = [];
  const achou = await banco.comEstudio(estudioId, async (tx) => {
    const [f] = await tx.consultar<{ estado: string }>("select estado from foto where id = $1 and galeria_id = $2", [fotoId, galeriaId]);
    if (!f) return false;
    if (f.estado === "falhou") return true;
    if (f.estado !== "enviando") return false;
    apagar = await abandonarFotoTx(tx, fotoId);
    return true;
  });
  if (armazenamento) for (const id of apagar) await excluirComTentativas(armazenamento, id);
  return achou;
}

// ---------------------------------------------------------------------------------------------------------------------
// G12 (TSK-0064): SUBSTITUIR A ALTA pela versao editada. O objeto novo nasce 'reservado' apontando para o antigo (substitui_id) e so
// troca de lugar, na MESMA transacao, quando o arquivo termina de ser gravado. A cota fecha certo: a reserva do novo vira uso real e o
// uso do antigo e devolvido (usado = usado - antigo + novo). Falha ou desistencia: so a reserva e devolvida e a alta antiga segue valendo.
// ---------------------------------------------------------------------------------------------------------------------
export type ResultadoReservaSubstituicao =
  | { ok: true; objetoId: string; bytes: number; antigoBytes: number }
  | ErroEnvio;

/** Reserva a cota do arquivo novo (so a alta; limite por arquivo vem da cota do estudio) e cria o objeto substituto. */
export async function reservarSubstituicaoAlta(banco: Banco, estudioId: string, galeriaId: string, fotoId: string, corpo: unknown): Promise<ResultadoReservaSubstituicao> {
  const nao = (): ErroEnvio => ({ ok: false, status: 404, erro: "nao_encontrada", mensagem: "Foto não encontrada." });
  if (!idValido(galeriaId) || !idValido(fotoId)) return nao();
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoReservaSubstituicao> => {
    const [f] = await tx.consultar<{ estado: string; galeria_estado: string }>(
      "select f.estado, g.estado as galeria_estado from foto f join galeria g on g.id = f.galeria_id where f.id = $1 and f.galeria_id = $2", [fotoId, galeriaId]);
    if (!f) return nao();
    if (f.galeria_estado === "encerrada") return { ok: false, status: 409, erro: "galeria_encerrada", mensagem: "Esta galeria está encerrada e não aceita novas fotos." };
    if (f.estado !== "pronta") return { ok: false, status: 409, erro: "foto_nao_pronta", mensagem: "Só é possível substituir a alta de uma foto pronta." };
    const cota = await lerCota(tx);
    if (!cota) return { ok: false, status: 409, erro: "sem_cota", mensagem: "O estúdio não tem cota de armazenamento configurada. Fale com o administrador." };
    const c = typeof corpo === "object" && corpo !== null && !Array.isArray(corpo) ? (corpo as Record<string, unknown>) : {};
    const bytes = inteiro(c.bytes, 1, 2 ** 40);
    if (bytes === null) return { ok: false, status: 400, erro: "pedido_invalido", mensagem: "Informe o tamanho do arquivo novo (bytes)." };
    if (bytes > cota.limiteArquivo) return { ok: false, status: 413, erro: "arquivo_grande", mensagem: `A foto tem ${(bytes / 1024 ** 2).toFixed(1).replace(".", ",")} MB e o limite por arquivo é ${Math.floor(cota.limiteArquivo / 1024 ** 2)} MB.` };
    const [antigo] = await tx.consultar<{ id: string; bytes: number | string }>("select id, bytes from objeto where foto_id = $1 and variante = 'alta' and estado = 'gravado' and substitui_id is null", [fotoId]);
    if (!antigo) return { ok: false, status: 409, erro: "sem_alta", mensagem: "Esta foto não tem uma alta guardada para substituir." };
    const [pendente] = await tx.consultar<{ id: string }>("select id from objeto where foto_id = $1 and substitui_id is not null and estado <> 'excluido'", [fotoId]);
    if (pendente) return { ok: false, status: 409, erro: "substituicao_em_andamento", mensagem: "Já existe uma substituição em andamento para esta foto. Conclua ou cancele antes de começar outra." };
    const r = await reservarCota(tx, bytes);
    if (!r.ok) return { ok: false, status: 409, erro: r.motivo, mensagem: r.mensagem };
    const [o] = await tx.consultar<{ id: string }>(
      "insert into objeto(galeria_id, foto_id, variante, bytes_reservados, substitui_id) values ($1, $2, 'alta', $3, $4) returning id", [galeriaId, fotoId, bytes, antigo.id]);
    return { ok: true, objetoId: o.id, bytes, antigoBytes: Number(antigo.bytes ?? 0) };
  });
}

/** Objeto substituto pendente (reservado) da foto da galeria do estudio da sessao; null se nao existe ou e de outro estudio/galeria. */
export async function localizarSubstituicao(tx: ExecutorSql, galeriaId: string, fotoId: string): Promise<ObjetoParaEnvio | null> {
  if (!idValido(galeriaId) || !idValido(fotoId)) return null;
  const [o] = await tx.consultar<ObjetoParaEnvio>(
    `select o.id as objeto_id, o.estado, o.bytes_reservados, f.largura as foto_largura, f.altura as foto_altura, f.estado as foto_estado, g.estado as galeria_estado
       from objeto o join foto f on f.id = o.foto_id and f.galeria_id = o.galeria_id join galeria g on g.id = o.galeria_id
      where o.galeria_id = $1 and o.foto_id = $2 and o.variante = 'alta' and o.substitui_id is not null and o.estado = 'reservado'`, [galeriaId, fotoId]);
  return o ?? null;
}

/**
 * Arquivo novo gravado: TROCA a alta (novo 'gravado', antigo 'excluido', uso do antigo devolvido, reserva do novo vira uso) numa so transacao.
 * Devolve o id do objeto antigo para o chamador apagar do armazenamento depois do commit, ou null se o substituto nao estava mais pendente.
 */
export async function concluirSubstituicaoAlta(banco: Banco, estudioId: string, usuarioId: string, objetoId: string, bytes: number, sha256: string): Promise<{ antigoId: string; antigoBytes: number } | null> {
  return banco.comEstudio(estudioId, async (tx) => {
    const [n] = await tx.consultar<{ bytes_reservados: number | string; substitui_id: string; foto_id: string; galeria_id: string }>(
      "update objeto set estado = 'gravado', bytes = $2, sha256 = $3 where id = $1 and estado = 'reservado' and substitui_id is not null returning bytes_reservados, substitui_id, foto_id, galeria_id",
      [objetoId, bytes, sha256]);
    if (!n) return null;
    await confirmarUso(tx, Number(n.bytes_reservados), bytes);
    const [a] = await tx.consultar<{ bytes: number | string }>("update objeto set estado = 'excluido' where id = $1 and estado = 'gravado' returning bytes", [n.substitui_id]);
    const antigoBytes = Number(a?.bytes ?? 0);
    if (a) await devolverUso(tx, antigoBytes);
    await tx.executar("update objeto set substitui_id = null where id = $1", [objetoId]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "alta_substituida", entidade: "galeria", entidadeId: n.galeria_id, detalhes: { foto: n.foto_id, bytes_antes: antigoBytes, bytes_depois: bytes } });
    return { antigoId: n.substitui_id, antigoBytes };
  });
}

/** Desiste da substituicao: devolve so a reserva do arquivo novo; a alta antiga continua valendo. */
export async function cancelarSubstituicaoAlta(banco: Banco, estudioId: string, galeriaId: string, fotoId: string, armazenamento: ArmazenamentoObjetos | undefined): Promise<boolean> {
  if (!idValido(galeriaId) || !idValido(fotoId)) return false;
  let apagar: string | null = null;
  const achou = await banco.comEstudio(estudioId, async (tx) => {
    const [o] = await tx.consultar<{ id: string; bytes_reservados: number | string }>(
      "update objeto set estado = 'excluido' where galeria_id = $1 and foto_id = $2 and variante = 'alta' and substitui_id is not null and estado = 'reservado' returning id, bytes_reservados", [galeriaId, fotoId]);
    if (!o) return false;
    await liberarReserva(tx, Number(o.bytes_reservados));
    apagar = o.id; // um PUT em andamento pode ja ter gravado o arquivo
    return true;
  });
  if (armazenamento && apagar) await excluirComTentativas(armazenamento, apagar);
  return achou;
}

// ---------------------------------------------------------------------------------------------------------------------
// G13 (TSK-0065, pendencia da G04): EXCLUIR FOTO / GALERIA pela fotografa devolve a cota (devolverUso / liberarReserva) e apaga os arquivos.
// Exclusao = estado (foto 'excluida'; galeria 'encerrada'): linhas, auditoria e historico de acessos continuam.
// ---------------------------------------------------------------------------------------------------------------------
export type ResultadoExcluirFoto = { tipo: "ok"; bytesLiberados: number } | { tipo: "nao_encontrada" } | { tipo: "ja_excluida" } | { tipo: "sem_confirmacao" };

async function bytesDaFoto(tx: ExecutorSql, fotoId: string): Promise<number> {
  const [r] = await tx.consultar<{ b: number | string }>("select coalesce(sum(case when estado = 'gravado' then bytes else bytes_reservados end), 0) as b from objeto where foto_id = $1 and estado <> 'excluido'", [fotoId]);
  return Number(r?.b ?? 0);
}

export async function excluirFoto(banco: Banco, estudioId: string, usuarioId: string, galeriaId: string, fotoId: string, confirmado: boolean, armazenamento: ArmazenamentoObjetos | undefined): Promise<ResultadoExcluirFoto> {
  if (!idValido(galeriaId) || !idValido(fotoId)) return { tipo: "nao_encontrada" };
  let apagar: string[] = [];
  const r = await banco.comEstudio(estudioId, async (tx): Promise<ResultadoExcluirFoto> => {
    const [f] = await tx.consultar<{ estado: string }>("select estado from foto where id = $1 and galeria_id = $2", [fotoId, galeriaId]);
    if (!f) return { tipo: "nao_encontrada" };
    if (f.estado === "excluida") return { tipo: "ja_excluida" };
    // confirmacao EXPLICITA conferida aqui, no servidor (TSK-0072 item 4): so depois de provar que a foto e deste estudio/galeria (nao vaza existencia)
    if (confirmado !== true) return { tipo: "sem_confirmacao" };
    const bytes = await bytesDaFoto(tx, fotoId);
    apagar = await abandonarFotoTx(tx, fotoId, "excluida");
    await tx.executar("update foto set entregue = false where id = $1", [fotoId]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "foto_excluida", entidade: "galeria", entidadeId: galeriaId, detalhes: { foto: fotoId, bytes } });
    return { tipo: "ok", bytesLiberados: bytes };
  });
  if (armazenamento) for (const id of apagar) await excluirComTentativas(armazenamento, id);
  return r;
}

export type ResultadoExcluirGaleria = { tipo: "ok"; fotos: number; bytesLiberados: number } | { tipo: "nao_encontrada" } | { tipo: "ja_encerrada" } | { tipo: "nome_nao_confere" };

const normalizar = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");

/** Exclui TODAS as fotos da galeria (cota devolvida), cancela o link, derruba as sessoes e encerra a galeria. Exige digitar o nome da cliente. */
export async function excluirGaleria(banco: Banco, estudioId: string, usuarioId: string, galeriaId: string, nomeDigitado: string, armazenamento: ArmazenamentoObjetos | undefined): Promise<ResultadoExcluirGaleria> {
  if (!idValido(galeriaId)) return { tipo: "nao_encontrada" };
  let apagar: string[] = [];
  const r = await banco.comEstudio(estudioId, async (tx): Promise<ResultadoExcluirGaleria> => {
    const [g] = await tx.consultar<{ estado: string; cliente_nome: string }>("select g.estado, c.nome as cliente_nome from galeria g join cliente c on c.id = g.cliente_id where g.id = $1", [galeriaId]);
    if (!g) return { tipo: "nao_encontrada" };
    if (g.estado === "encerrada") return { tipo: "ja_encerrada" };
    if (normalizar(nomeDigitado) !== normalizar(g.cliente_nome)) return { tipo: "nome_nao_confere" };
    const fotos = await tx.consultar<{ id: string }>("select id from foto where galeria_id = $1 and estado <> 'excluida'", [galeriaId]);
    let bytes = 0;
    for (const f of fotos) { bytes += await bytesDaFoto(tx, f.id); apagar.push(...(await abandonarFotoTx(tx, f.id, "excluida"))); }
    await tx.executar("update foto set entregue = false where galeria_id = $1", [galeriaId]);
    await tx.executar("update galeria_link set revogado_em = now(), revogado_por = $2 where galeria_id = $1 and revogado_em is null", [galeriaId, usuarioId]);
    await tx.executar("delete from sessao_cliente where galeria_id = $1", [galeriaId]);
    await tx.executar("update galeria set estado = 'encerrada', atualizado_em = now() where id = $1", [galeriaId]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "galeria_excluida", entidade: "galeria", entidadeId: galeriaId, detalhes: { fotos: fotos.length, bytes } });
    return { tipo: "ok", fotos: fotos.length, bytesLiberados: bytes };
  });
  if (armazenamento) for (const id of apagar) await excluirComTentativas(armazenamento, id);
  return r;
}
