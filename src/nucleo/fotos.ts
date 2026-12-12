// Envio de fotos em lote (G05, TSK-0057): reserva de cota ANTES do envio, tres arquivos por foto (alta, previa, miniatura),
// conclusao e desistencia. Somente APIs Web. Todo acesso por comEstudio com o estudio da SESSAO.
// Limites por VARIANTE (plano galeria.md secao 11 item 6): previa com lado maior <= 2048 px e <= 600 000 bytes; miniatura com lado
// maior <= 400 px e <= 60 000 bytes; alta com limite proprio (limite por arquivo da cota, 60 MB por padrao) e sem limite de pixels.
import type { Banco, ExecutorSql } from "./banco.ts";
import type { ArmazenamentoObjetos } from "./armazenamento.ts";
import { confirmarUso, devolverUso, lerCota, liberarReserva, reservarCota } from "./cota.ts";
import { idValido } from "./clientes.ts";
import { textoLinha } from "./validacao.ts";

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

/** Libera a reserva/uso de uma foto 'enviando' e a marca 'falhou'. Devolve os objetos a apagar do armazenamento (gravados e reservados, pois um PUT em andamento pode ter gravado; depois do commit; excluir de arquivo inexistente e inofensivo). */
async function abandonarFotoTx(tx: ExecutorSql, fotoId: string): Promise<string[]> {
  const apagar: string[] = [];
  const objetos = await tx.consultar<{ id: string; estado: string; bytes: number | string | null; bytes_reservados: number | string }>(
    "select id, estado, bytes, bytes_reservados from objeto where foto_id = $1 and estado <> 'excluido'", [fotoId]);
  for (const o of objetos) {
    if (o.estado === "reservado") { await liberarReserva(tx, Number(o.bytes_reservados)); apagar.push(o.id); } // um PUT em andamento pode ja ter gravado o arquivo
    else if (o.estado === "gravado") { await devolverUso(tx, Number(o.bytes ?? 0)); apagar.push(o.id); }
    await tx.executar("update objeto set estado = 'excluido' where id = $1", [o.id]);
  }
  await tx.executar("update foto set estado = 'falhou' where id = $1", [fotoId]);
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
  if (armazenamento) for (const id of apagar) await armazenamento.excluir(id).catch(() => false);
  return resultado;
}

export interface ObjetoParaEnvio { objeto_id: string; estado: string; bytes_reservados: number | string; foto_largura: number; foto_altura: number; foto_estado: string; galeria_estado: string }

/** Objeto (foto x variante) da galeria do estudio da sessao; null se nao existe ou e de outro estudio/galeria. */
export async function localizarObjetoEnvio(tx: ExecutorSql, galeriaId: string, fotoId: string, variante: VarianteEnvio): Promise<ObjetoParaEnvio | null> {
  if (!idValido(galeriaId) || !idValido(fotoId)) return null;
  const [o] = await tx.consultar<ObjetoParaEnvio>(
    `select o.id as objeto_id, o.estado, o.bytes_reservados, f.largura as foto_largura, f.altura as foto_altura, f.estado as foto_estado, g.estado as galeria_estado
       from objeto o join foto f on f.id = o.foto_id and f.galeria_id = o.galeria_id join galeria g on g.id = o.galeria_id
      where o.galeria_id = $1 and o.foto_id = $2 and o.variante = $3 and o.estado <> 'excluido'`, [galeriaId, fotoId, variante]);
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
  if (armazenamento) for (const id of apagar) await armazenamento.excluir(id).catch(() => false);
  return achou;
}
