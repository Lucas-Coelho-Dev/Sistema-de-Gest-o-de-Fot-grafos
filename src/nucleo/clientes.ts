// Cadastro de cliente (US-E1-04). SEM dados de saude (US-E1-05). Todo acesso por comEstudio com o estudio da SESSAO;
// o estudio_id nunca e informado nos comandos de insercao: o banco o preenche com o estudio da sessao.
import type { Banco } from "./banco.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { normalizarEmail } from "./autenticacao.ts";
import { normalizarWhatsapp, textoLinha, textoLongo, validarDataNascimento, validarNomePessoa } from "./validacao.ts";

export const TIPOS_ENSAIO = [
  ["gestante", "Gestante"], ["recem_nascido", "Recém-nascido"], ["familia", "Família"], ["datas_comemorativas", "Datas comemorativas"], ["outro", "Outro"],
] as const;
export const MAX_FILHOS = 3;

export interface Filho { nome: string; nascimento: string | null }
export interface DadosCliente {
  nome: string;
  whatsapp: string;
  email: string | null;
  tipo_ensaio: string | null;
  como_conheceu: string | null;
  responsaveis: string | null;
  observacoes: string | null;
  filhos: Filho[];
}
export interface Cliente extends DadosCliente { id: string; criado_em: Date | string; atualizado_em: Date | string; arquivado_em: Date | string | null }

export type EntradaCliente = Record<string, string | undefined>;
export type ValidacaoCliente = { ok: true; valor: DadosCliente } | { ok: false; erros: Record<string, string> };

/** Campos do formulario: nome, whatsapp, email, tipo, conheceu, responsaveis, obs, filho_nome_1..3, filho_nasc_1..3. */
export function validarCliente(e: EntradaCliente, hoje: Date = new Date()): ValidacaoCliente {
  const erros: Record<string, string> = {};
  const nome = validarNomePessoa(e.nome, "Nome");
  if (!nome.ok) erros.nome = nome.erro;
  const zap = normalizarWhatsapp(e.whatsapp, "WhatsApp");
  if (!zap.ok) erros.whatsapp = zap.erro;
  let email: string | null = null;
  if ((e.email ?? "").trim() !== "") {
    email = normalizarEmail(e.email);
    if (!email) erros.email = "E-mail: digite um e-mail válido, como nome@exemplo.com.";
  }
  let tipo: string | null = null;
  if ((e.tipo ?? "") !== "") {
    if (TIPOS_ENSAIO.some(([v]) => v === e.tipo)) tipo = e.tipo as string;
    else erros.tipo = "Tipo de ensaio: escolha uma das opções da lista.";
  }
  const opcional = (campo: string, bruto: string | undefined, rotulo: string, maximo: number, longo = false): string | null => {
    const r = longo ? textoLongo(bruto, rotulo, maximo) : textoLinha(bruto, rotulo, maximo);
    if (!r.ok) { erros[campo] = r.erro; return null; }
    return r.valor === "" ? null : r.valor;
  };
  const conheceu = opcional("conheceu", e.conheceu, "Como conheceu o estúdio", 120);
  const responsaveis = opcional("responsaveis", e.responsaveis, "Responsáveis", 200);
  const observacoes = opcional("obs", e.obs, "Observações", 2000, true);
  const filhos: Filho[] = [];
  for (let i = 1; i <= MAX_FILHOS; i++) {
    const n = (e[`filho_nome_${i}`] ?? "").trim();
    const d = (e[`filho_nasc_${i}`] ?? "").trim();
    if (n === "" && d === "") continue;
    const nf = validarNomePessoa(n, `Filho ${i}: nome`);
    if (!nf.ok) { erros[`filho_nome_${i}`] = n === "" ? `Filho ${i}: informe o nome.` : nf.erro; continue; }
    const df = validarDataNascimento(d, `Filho ${i}: data de nascimento`, hoje);
    if (!df.ok) { erros[`filho_nasc_${i}`] = df.erro; continue; }
    filhos.push({ nome: nf.valor, nascimento: df.valor });
  }
  if (Object.keys(erros).length > 0 || !nome.ok || !zap.ok) return { ok: false, erros };
  return { ok: true, valor: { nome: nome.valor, whatsapp: zap.valor, email, tipo_ensaio: tipo, como_conheceu: conheceu, responsaveis, observacoes, filhos } };
}

async function gravarFilhos(tx: import("./banco.ts").ExecutorSql, clienteId: string, filhos: Filho[]): Promise<void> {
  await tx.executar("delete from cliente_filho where cliente_id = $1", [clienteId]);
  let ordem = 0;
  for (const f of filhos) {
    await tx.executar("insert into cliente_filho(cliente_id, nome, nascimento, ordem) values ($1, $2, $3::date, $4)", [clienteId, f.nome, f.nascimento, ordem++]);
  }
}

/** Cria a cliente dentro de uma transacao ja aberta do estudio (usado tambem ao agendar ensaio com cliente nova). */
export async function criarClienteTx(tx: import("./banco.ts").ExecutorSql, estudioId: string, usuarioId: string, d: DadosCliente): Promise<string> {
  const [r] = await tx.consultar<{ id: string }>(
    "insert into cliente(nome, whatsapp, email, tipo_ensaio, como_conheceu, responsaveis, observacoes) values ($1, $2, $3, $4, $5, $6, $7) returning id",
    [d.nome, d.whatsapp, d.email, d.tipo_ensaio, d.como_conheceu, d.responsaveis, d.observacoes]);
  await gravarFilhos(tx, r.id, d.filhos);
  await registrarAuditoria(tx, { estudioId, usuarioId, acao: "cliente_criado", entidade: "cliente", entidadeId: r.id });
  return r.id;
}

export async function criarCliente(banco: Banco, estudioId: string, usuarioId: string, d: DadosCliente): Promise<string> {
  return banco.comEstudio(estudioId, (tx) => criarClienteTx(tx, estudioId, usuarioId, d));
}

export const formatarTipo = (v: string | null): string => TIPOS_ENSAIO.find(([k]) => k === v)?.[1] ?? "";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const idValido = (id: string): boolean => ID.test(id);

export async function obterCliente(banco: Banco, estudioId: string, id: string): Promise<Cliente | null> {
  if (!idValido(id)) return null;
  return banco.comEstudio(estudioId, async (tx) => {
    const [c] = await tx.consultar<Omit<Cliente, "filhos">>(
      "select id, nome, whatsapp, email, tipo_ensaio, como_conheceu, responsaveis, observacoes, criado_em, atualizado_em, arquivado_em from cliente where id = $1", [id]);
    if (!c) return null;
    const filhos = await tx.consultar<{ nome: string; nascimento: string | null }>(
      "select nome, to_char(nascimento, 'YYYY-MM-DD') as nascimento from cliente_filho where cliente_id = $1 order by ordem, id", [id]);
    return { ...c, filhos };
  });
}

/** Devolve false se o cliente nao existe neste estudio (inclusive se for de outro). */
export async function editarCliente(banco: Banco, estudioId: string, usuarioId: string, id: string, d: DadosCliente): Promise<boolean> {
  const atual = await obterCliente(banco, estudioId, id);
  if (!atual) return false;
  const alterados: string[] = [];
  for (const k of ["nome", "whatsapp", "email", "tipo_ensaio", "como_conheceu", "responsaveis", "observacoes"] as const) {
    if (atual[k] !== d[k]) alterados.push(k);
  }
  if (JSON.stringify(atual.filhos) !== JSON.stringify(d.filhos)) alterados.push("filhos");
  if (alterados.length === 0) return true;
  return banco.comEstudio(estudioId, async (tx) => {
    const linhas = await tx.consultar(
      "update cliente set nome = $2, whatsapp = $3, email = $4, tipo_ensaio = $5, como_conheceu = $6, responsaveis = $7, observacoes = $8, atualizado_em = now() where id = $1 returning id",
      [id, d.nome, d.whatsapp, d.email, d.tipo_ensaio, d.como_conheceu, d.responsaveis, d.observacoes]);
    if (linhas.length === 0) return false;
    await gravarFilhos(tx, id, d.filhos);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "cliente_editado", entidade: "cliente", entidadeId: id, detalhes: { campos: alterados } });
    return true;
  });
}

export interface ItemLista { id: string; nome: string; whatsapp: string; tipo_ensaio: string | null }
export const LIMITE_LISTA = 1000;

/**
 * Lista do estudio da sessao (so clientes NAO arquivadas), com busca por parte do nome ou do WhatsApp e filtro opcional por tipo de ensaio.
 * Filtro de agenda especial: previsto para a E2 (DEC-0012); ainda nao existe dado para filtrar.
 */
export async function listarClientes(banco: Banco, estudioId: string, busca: string, tipo: string = ""): Promise<ItemLista[]> {
  const q = busca.trim().slice(0, 100);
  const digitos = /\p{L}/u.test(q) ? "" : q.replace(/\D/g, "");
  const t = TIPOS_ENSAIO.some(([v]) => v === tipo) ? tipo : "";
  return banco.comEstudio(estudioId, (tx) => tx.consultar<ItemLista>(
    `select id, nome, whatsapp, tipo_ensaio from cliente
      where arquivado_em is null and ($3::text = '' or tipo_ensaio = $3::text)
        and ($1::text = '' or strpos(lower(nome), lower($1::text)) > 0 or ($2::text <> '' and strpos(whatsapp, $2::text) > 0))
      order by lower(nome), id limit 1000`, [q, digitos, t]));
}

/** Arquiva (esconde da lista) sem apagar. Devolve false se nao existe neste estudio ou ja esta arquivada. */
export async function arquivarCliente(banco: Banco, estudioId: string, usuarioId: string, id: string): Promise<boolean> {
  if (!idValido(id)) return false;
  return banco.comEstudio(estudioId, async (tx) => {
    const r = await tx.consultar("update cliente set arquivado_em = now(), atualizado_em = now() where id = $1 and arquivado_em is null returning id", [id]);
    if (r.length === 0) return false;
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "cliente_arquivado", entidade: "cliente", entidadeId: id });
    return true;
  });
}

export interface EnsaioDaCliente { id: string; tipo: string; inicio: Date | string; local_tipo: string; status: string }

/** Ensaios da cliente em ordem de data (mais recente primeiro). */
export async function listarEnsaiosDaCliente(banco: Banco, estudioId: string, clienteId: string): Promise<EnsaioDaCliente[]> {
  if (!idValido(clienteId)) return [];
  return banco.comEstudio(estudioId, (tx) => tx.consultar<EnsaioDaCliente>(
    "select id, tipo, inicio, local_tipo, status from ensaio where cliente_id = $1 order by inicio desc, id", [clienteId]));
}
