// Ensaios (US-E1-07): agendar, avisos de conflito e de intervalo entre externos, status com historico.
// Todo acesso por comEstudio com o estudio da SESSAO; estudio_id nunca vem de formulario (o banco o preenche).
// Datas e horas digitadas e exibidas no horario de America/Sao_Paulo; o banco guarda instantes.
import type { Banco, ExecutorSql } from "./banco.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { TIPOS_ENSAIO, criarClienteTx, idValido, validarCliente } from "./clientes.ts";
import { instanteSaoPaulo } from "./fuso.ts";
import { textoLinha, textoLongo } from "./validacao.ts";

export const STATUS_ENSAIO = [
  ["aguardando_sinal", "Aguardando sinal"], ["confirmado", "Confirmado"], ["realizado", "Realizado"], ["cancelado", "Cancelado"], ["faltou", "Faltou"],
] as const;
export type StatusEnsaio = (typeof STATUS_ENSAIO)[number][0];
export const rotuloStatus = (s: string) => STATUS_ENSAIO.find(([k]) => k === s)?.[1] ?? s;
export const INTERVALO_PADRAO_MIN = 60;
export const DURACAO_PADRAO_MIN = 60;

export interface NovoEnsaio {
  clienteId: string | null;
  novaCliente: { nome: string; whatsapp: string } | null;
  tipo: string;
  inicio: Date;
  fim: Date;
  duracao: number;
  local: "estudio" | "externo";
  endereco: string | null;
  observacoes: string | null;
}
export type EntradaEnsaio = Record<string, string | undefined>;
export type ValidacaoEnsaio = { ok: true; valor: NovoEnsaio } | { ok: false; erros: Record<string, string> };
export const CAMPOS_ENSAIO = ["cliente", "n_nome", "n_zap", "tipo", "data", "hora", "duracao", "local", "endereco", "obs", "confirmar"] as const;

/** Campos: cliente (id), n_nome e n_zap (cliente nova), tipo, data (aaaa-mm-dd), hora (hh:mm), duracao (min), local, endereco, obs. */
export function validarEnsaio(e: EntradaEnsaio): ValidacaoEnsaio {
  const erros: Record<string, string> = {};
  let clienteId: string | null = null;
  let novaCliente: NovoEnsaio["novaCliente"] = null;
  const temNova = (e.n_nome ?? "").trim() !== "" || (e.n_zap ?? "").trim() !== "";
  if (temNova) {
    if ((e.cliente ?? "") !== "") erros.cliente = "Cliente: escolha uma cliente da lista OU cadastre uma nova, não as duas.";
    const v = validarCliente({ nome: e.n_nome, whatsapp: e.n_zap });
    if (!v.ok) { if (v.erros.nome) erros.n_nome = v.erros.nome; if (v.erros.whatsapp) erros.n_zap = v.erros.whatsapp; }
    else novaCliente = { nome: v.valor.nome, whatsapp: v.valor.whatsapp };
  } else if ((e.cliente ?? "") === "") erros.cliente = "Cliente: escolha uma cliente ou cadastre uma nova.";
  else if (!idValido(e.cliente ?? "")) erros.cliente = "Cliente: escolha uma cliente da lista.";
  else clienteId = e.cliente as string;

  const tipo = e.tipo ?? "";
  if (tipo === "") erros.tipo = "Tipo de ensaio: escolha uma das opções.";
  else if (!TIPOS_ENSAIO.some(([v]) => v === tipo)) erros.tipo = "Tipo de ensaio: escolha uma das opções da lista.";

  const data = (e.data ?? "").trim();
  const hora = (e.hora ?? "").trim();
  let inicio: Date | null = null;
  if (data === "") erros.data = "Data: informe o dia do ensaio.";
  if (hora === "") erros.hora = "Hora de início: informe a hora.";
  if (data !== "" && hora !== "") {
    inicio = instanteSaoPaulo(data, hora);
    if (!inicio) { if (instanteSaoPaulo(data, "12:00") === null) erros.data = "Data: digite uma data válida."; else erros.hora = "Hora de início: digite uma hora válida, como 09:30."; }
    else if (Number(data.slice(0, 4)) < 2020 || Number(data.slice(0, 4)) > 2100) { erros.data = "Data: use um ano entre 2020 e 2100."; inicio = null; }
  }
  let duracao = DURACAO_PADRAO_MIN;
  const dur = (e.duracao ?? "").trim();
  if (dur !== "") {
    if (!/^\d{1,3}$/.test(dur) || Number(dur) < 15 || Number(dur) > 720) erros.duracao = "Duração: use um número de minutos entre 15 e 720.";
    else duracao = Number(dur);
  }
  const local = e.local === "externo" ? "externo" : e.local === "estudio" ? "estudio" : null;
  if (!local) erros.local = "Local: escolha Estúdio ou Externo.";
  let endereco: string | null = null;
  const end = textoLinha(e.endereco, "Endereço", 300);
  if (!end.ok) erros.endereco = end.erro;
  else if (local === "externo") { if (end.valor === "") erros.endereco = "Endereço: informe o endereço do ensaio externo."; else endereco = end.valor; }
  const obs = textoLongo(e.obs, "Observações", 2000);
  if (!obs.ok) erros.obs = obs.erro;
  if (Object.keys(erros).length > 0 || !inicio || !local || !obs.ok) return { ok: false, erros };
  return {
    ok: true,
    valor: { clienteId, novaCliente, tipo, inicio, fim: new Date(inicio.getTime() + duracao * 60000), duracao, local, endereco, observacoes: obs.valor === "" ? null : obs.valor },
  };
}

export interface EnsaioResumo { id: string; cliente_nome: string; inicio: Date | string; fim: Date | string; duracao_min: number; local_tipo: string }
export interface AvisoIntervalo extends EnsaioResumo { folga_min: number; posicao: "antes" | "depois" }
export interface Avisos { conflitos: EnsaioResumo[]; intervalos: AvisoIntervalo[]; minimo: number }
export const haAvisos = (a: Avisos) => a.conflitos.length > 0 || a.intervalos.length > 0;

const ATIVOS = "('aguardando_sinal', 'confirmado', 'realizado')"; // cancelado e faltou liberam o horario

export async function lerIntervaloMinimo(tx: ExecutorSql): Promise<number> {
  const [c] = await tx.consultar<{ intervalo_externo_min: number }>("select intervalo_externo_min from config_estudio");
  return c?.intervalo_externo_min ?? INTERVALO_PADRAO_MIN;
}

/** Ensaios do estudio que colidem com [inicio, fim) e, para externo, externos com folga menor que o minimo configurado. */
export async function calcularAvisos(tx: ExecutorSql, inicio: Date, fim: Date, local: "estudio" | "externo", ignorarId: string | null = null): Promise<Avisos> {
  const i = inicio.toISOString();
  const f = fim.toISOString();
  const ig = ignorarId ?? "";
  const minimo = await lerIntervaloMinimo(tx);
  const conflitos = await tx.consultar<EnsaioResumo>(
    `select e.id, c.nome as cliente_nome, e.inicio, e.fim, e.duracao_min, e.local_tipo from ensaio e join cliente c on c.id = e.cliente_id
      where e.status in ('aguardando_sinal', 'confirmado', 'realizado') and e.id::text <> $3::text and e.inicio < $2::timestamptz and e.fim > $1::timestamptz order by e.inicio`, [i, f, ig]);
  let intervalos: AvisoIntervalo[] = [];
  if (local === "externo" && minimo > 0) {
    const antes = await tx.consultar<EnsaioResumo>(
      `select e.id, c.nome as cliente_nome, e.inicio, e.fim, e.duracao_min, e.local_tipo from ensaio e join cliente c on c.id = e.cliente_id
        where e.local_tipo = 'externo' and e.status in ('aguardando_sinal', 'confirmado', 'realizado') and e.id::text <> $3::text
          and e.fim <= $1::timestamptz and e.fim > $1::timestamptz - make_interval(mins => $2::int) order by e.fim desc`, [i, minimo, ig]);
    const depois = await tx.consultar<EnsaioResumo>(
      `select e.id, c.nome as cliente_nome, e.inicio, e.fim, e.duracao_min, e.local_tipo from ensaio e join cliente c on c.id = e.cliente_id
        where e.local_tipo = 'externo' and e.status in ('aguardando_sinal', 'confirmado', 'realizado') and e.id::text <> $3::text
          and e.inicio >= $1::timestamptz and e.inicio < $1::timestamptz + make_interval(mins => $2::int) order by e.inicio`, [f, minimo, ig]);
    intervalos = [
      ...antes.map((x) => ({ ...x, posicao: "antes" as const, folga_min: Math.round((inicio.getTime() - new Date(x.fim).getTime()) / 60000) })),
      ...depois.map((x) => ({ ...x, posicao: "depois" as const, folga_min: Math.round((new Date(x.inicio).getTime() - fim.getTime()) / 60000) })),
    ];
  }
  return { conflitos, intervalos, minimo };
}

export type ResultadoCriacao = { tipo: "ok"; id: string } | { tipo: "avisos"; avisos: Avisos } | { tipo: "cliente_inexistente" };

/**
 * Cria o ensaio (e a cliente nova, se pedida) numa unica transacao. Com conflito ou intervalo curto, so grava se
 * confirmouAvisos for verdadeiro (decisao consciente da fotografa); a confirmacao fica na auditoria.
 */
export async function criarEnsaio(banco: Banco, estudioId: string, usuarioId: string, v: NovoEnsaio, confirmouAvisos: boolean): Promise<ResultadoCriacao> {
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoCriacao> => {
    const avisos = await calcularAvisos(tx, v.inicio, v.fim, v.local);
    if (haAvisos(avisos) && !confirmouAvisos) return { tipo: "avisos", avisos };
    let clienteId = v.clienteId;
    if (v.novaCliente) {
      clienteId = await criarClienteTx(tx, estudioId, usuarioId, { nome: v.novaCliente.nome, whatsapp: v.novaCliente.whatsapp, email: null, tipo_ensaio: v.tipo, como_conheceu: null, responsaveis: null, observacoes: null, filhos: [] });
    } else if ((await tx.consultar("select id from cliente where id = $1 and arquivado_em is null", [clienteId])).length === 0) return { tipo: "cliente_inexistente" };
    const [r] = await tx.consultar<{ id: string }>(
      "insert into ensaio(cliente_id, tipo, inicio, fim, duracao_min, local_tipo, endereco, observacoes, status) values ($1, $2, $3::timestamptz, $4::timestamptz, $5, $6, $7, $8, 'aguardando_sinal') returning id",
      [clienteId, v.tipo, v.inicio.toISOString(), v.fim.toISOString(), v.duracao, v.local, v.endereco, v.observacoes]);
    await tx.executar("insert into ensaio_status_historico(ensaio_id, status, registrado_por) values ($1, 'aguardando_sinal', $2)", [r.id, usuarioId]);
    const detalhes: Record<string, unknown> = { local: v.local, cliente_nova: v.novaCliente !== null };
    if (haAvisos(avisos)) { detalhes.confirmou_conflito = avisos.conflitos.length > 0; detalhes.confirmou_intervalo_curto = avisos.intervalos.length > 0; }
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "ensaio_criado", entidade: "ensaio", entidadeId: r.id, detalhes });
    return { tipo: "ok", id: r.id };
  });
}

export interface Ensaio {
  id: string; cliente_id: string; cliente_nome: string; cliente_whatsapp: string; tipo: string;
  inicio: Date | string; fim: Date | string; duracao_min: number; local_tipo: "estudio" | "externo"; endereco: string | null; observacoes: string | null; status: StatusEnsaio;
  historico: { status: string; criado_em: Date | string; quem: string }[];
}

export async function obterEnsaio(banco: Banco, estudioId: string, id: string): Promise<Ensaio | null> {
  if (!idValido(id)) return null;
  return banco.comEstudio(estudioId, async (tx) => {
    const [e] = await tx.consultar<Omit<Ensaio, "historico">>(
      "select e.id, e.cliente_id, c.nome as cliente_nome, c.whatsapp as cliente_whatsapp, e.tipo, e.inicio, e.fim, e.duracao_min, e.local_tipo, e.endereco, e.observacoes, e.status from ensaio e join cliente c on c.id = e.cliente_id where e.id = $1", [id]);
    if (!e) return null;
    const historico = await tx.consultar<Ensaio["historico"][number]>(
      "select h.status, h.criado_em, u.nome as quem from ensaio_status_historico h join usuario u on u.id = h.registrado_por where h.ensaio_id = $1 order by h.id desc", [id]);
    return { ...e, historico };
  });
}

export type ResultadoStatus = boolean | "igual" | { avisos: Avisos };
const INATIVOS = ["cancelado", "faltou"];

/**
 * Muda o status e registra no historico (so insercao). Devolve false se o ensaio nao existe neste estudio; "igual" se nao mudou.
 * Ao reativar um ensaio cancelado/faltou, reavalia conflito e intervalo curto (calcularAvisos): havendo aviso, so grava com
 * confirmouAvisos verdadeiro (decisao consciente, registrada na auditoria); senao devolve { avisos }.
 */
export async function alterarStatus(banco: Banco, estudioId: string, usuarioId: string, id: string, novo: string, confirmouAvisos = false): Promise<ResultadoStatus> {
  if (!idValido(id) || !STATUS_ENSAIO.some(([k]) => k === novo)) return false;
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoStatus> => {
    const [e] = await tx.consultar<{ status: string; inicio: Date | string; fim: Date | string; local_tipo: "estudio" | "externo" }>("select status, inicio, fim, local_tipo from ensaio where id = $1", [id]);
    if (!e) return false;
    if (e.status === novo) return "igual";
    const detalhes: Record<string, unknown> = { de: e.status, para: novo };
    if (INATIVOS.includes(e.status) && !INATIVOS.includes(novo)) {
      const avisos = await calcularAvisos(tx, new Date(e.inicio), new Date(e.fim), e.local_tipo, id);
      if (haAvisos(avisos)) {
        if (!confirmouAvisos) return { avisos };
        detalhes.confirmou_conflito = avisos.conflitos.length > 0;
        detalhes.confirmou_intervalo_curto = avisos.intervalos.length > 0;
      }
    }
    await tx.executar("update ensaio set status = $2, atualizado_em = now() where id = $1", [id, novo]);
    await tx.executar("insert into ensaio_status_historico(ensaio_id, status, registrado_por) values ($1, $2, $3)", [id, novo, usuarioId]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "ensaio_status_alterado", entidade: "ensaio", entidadeId: id, detalhes });
    return true;
  });
}
