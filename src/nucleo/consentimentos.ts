// Consentimentos da cliente (US-E1-05 itens 2 a 5). Historico imutavel: so insercao (app_rls sem UPDATE/DELETE + gatilhos).
// Finalidade (a): realizar o ensaio e entregar as fotos. Finalidade (b): portfolio e redes sociais (padrao: NAO autorizado).
import type { Banco, ExecutorSql } from "./banco.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { idValido } from "./clientes.ts";
import { textoLongo } from "./validacao.ts";

export const TERMO_PADRAO = "Texto provisório de exemplo: autorizo o estúdio a tratar meus dados e, se eu mesma(o) marcar, a usar imagens em portfólio e redes sociais. Este texto será substituído pela redação final revisada por advogado.";
export const LIMITE_TERMO = 5000;

export interface Termo { versao: number; texto: string; provisorio: boolean }
export interface RegistroConsentimento { id: number; autoriza_ensaio: boolean; autoriza_imagem: boolean; termo_versao: number; quem: string; criado_em: Date | string }
export interface EstadoConsentimento {
  termo: Termo;
  /** Situacao vigente. Sem registro: ambas nao autorizadas (padrao). */
  ensaio: boolean;
  imagem: boolean;
  registrado: boolean;
  ultimo: RegistroConsentimento | null;
  historico: RegistroConsentimento[];
}

export type EntradaConsentimento = Record<string, string | undefined>;
export interface DadosConsentimento { ensaio: boolean; imagem: boolean; termo: string }
export type ValidacaoConsentimento = { ok: true; valor: DadosConsentimento } | { ok: false; erros: Record<string, string> };

/** Campos: fa e fb ("sim" ou "nao"), termo (texto). Autorizacao so vale com "sim" explicito. */
export function validarConsentimento(e: EntradaConsentimento): ValidacaoConsentimento {
  const erros: Record<string, string> = {};
  const par = (v: string | undefined, campo: string, rotulo: string): boolean => {
    if (v === "sim") return true;
    if (v === "nao") return false;
    erros[campo] = `${rotulo}: escolha Autorizado ou Não autorizado.`;
    return false;
  };
  const ensaio = par(e.fa, "fa", "Finalidade A");
  const imagem = par(e.fb, "fb", "Finalidade B");
  const t = textoLongo(e.termo, "Texto do termo", LIMITE_TERMO);
  if (!t.ok) erros.termo = t.erro;
  else if (t.valor === "") erros.termo = "Texto do termo: não pode ficar vazio.";
  if (Object.keys(erros).length > 0 || !t.ok) return { ok: false, erros };
  return { ok: true, valor: { ensaio, imagem, termo: t.valor } };
}

async function termoAtual(tx: ExecutorSql): Promise<Termo> {
  const [t] = await tx.consultar<{ versao: number; texto: string }>("select versao, texto from termo_consentimento order by versao desc limit 1");
  return t ? { ...t, provisorio: t.texto === TERMO_PADRAO } : { versao: 1, texto: TERMO_PADRAO, provisorio: true };
}

export async function lerConsentimentos(banco: Banco, estudioId: string, clienteId: string): Promise<EstadoConsentimento | null> {
  if (!idValido(clienteId)) return null;
  return banco.comEstudio(estudioId, async (tx) => {
    if ((await tx.consultar("select id from cliente where id = $1", [clienteId])).length === 0) return null;
    const historico = await tx.consultar<RegistroConsentimento>(
      "select r.id::int as id, r.autoriza_ensaio, r.autoriza_imagem, r.termo_versao, u.nome as quem, r.criado_em from consentimento_registro r join usuario u on u.id = r.registrado_por where r.cliente_id = $1 order by r.id desc",
      [clienteId]);
    const ultimo = historico[0] ?? null;
    return { termo: await termoAtual(tx), ensaio: ultimo?.autoriza_ensaio ?? false, imagem: ultimo?.autoriza_imagem ?? false, registrado: ultimo !== null, ultimo, historico };
  });
}

/**
 * Grava o consentimento. Texto do termo diferente do vigente cria nova versao (as antigas ficam). Um novo registro e
 * criado se ainda nao ha nenhum ou se alguma das finalidades mudou (alteracao/revogacao). Devolve null se a cliente nao existe.
 */
export async function salvarConsentimento(banco: Banco, estudioId: string, usuarioId: string, clienteId: string, d: DadosConsentimento): Promise<{ registrou: boolean; termoNovo: boolean; versao: number } | null> {
  if (!idValido(clienteId)) return null;
  return banco.comEstudio(estudioId, async (tx) => {
    if ((await tx.consultar("select id from cliente where id = $1", [clienteId])).length === 0) return null;
    let termo = await termoAtual(tx);
    let termoNovo = false;
    const existe = await tx.consultar("select 1 from termo_consentimento where versao = $1", [termo.versao]);
    if (existe.length === 0) { // primeira versao: o texto provisorio padrao passa a existir no banco
      await tx.executar("insert into termo_consentimento(versao, texto, criado_por) values (1, $1, $2)", [termo.texto, usuarioId]);
    }
    if (d.termo !== termo.texto) {
      const [n] = await tx.consultar<{ versao: number }>(
        "insert into termo_consentimento(versao, texto, criado_por) select coalesce(max(versao), 0) + 1, $1, $2 from termo_consentimento returning versao", [d.termo, usuarioId]);
      termo = { versao: n.versao, texto: d.termo, provisorio: false };
      termoNovo = true;
      await registrarAuditoria(tx, { estudioId, usuarioId, acao: "termo_consentimento_editado", entidade: "termo_consentimento", entidadeId: String(n.versao), detalhes: { versao: n.versao } });
    }
    const [u] = await tx.consultar<{ autoriza_ensaio: boolean; autoriza_imagem: boolean }>(
      "select autoriza_ensaio, autoriza_imagem from consentimento_registro where cliente_id = $1 order by id desc limit 1", [clienteId]);
    const mudou = !u || u.autoriza_ensaio !== d.ensaio || u.autoriza_imagem !== d.imagem;
    if (mudou) {
      await tx.executar(
        "insert into consentimento_registro(cliente_id, autoriza_ensaio, autoriza_imagem, termo_versao, registrado_por) values ($1, $2, $3, $4, $5)",
        [clienteId, d.ensaio, d.imagem, termo.versao, usuarioId]);
      const finalidades = [!u || u.autoriza_ensaio !== d.ensaio ? "a" : "", !u || u.autoriza_imagem !== d.imagem ? "b" : ""].filter(Boolean);
      await registrarAuditoria(tx, { estudioId, usuarioId, acao: "consentimento_registrado", entidade: "cliente", entidadeId: clienteId, detalhes: { termo_versao: termo.versao, finalidades_alteradas: finalidades } });
    }
    return { registrou: mudou, termoNovo, versao: termo.versao };
  });
}
