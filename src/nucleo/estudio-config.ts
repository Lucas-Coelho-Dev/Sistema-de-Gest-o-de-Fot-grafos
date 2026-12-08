// Configuracao do estudio (US-E1-03). Todo acesso por comEstudio com o estudio da SESSAO.
import type { Banco } from "./banco.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { MODELOS_PADRAO, TIPOS_MODELO, validarModelo, type TipoModelo } from "./modelos-mensagem.ts";
import { normalizarWhatsapp, textoLinha, textoLongo } from "./validacao.ts";

export interface ConfigEstudio {
  nome: string;
  /** Somente digitos com 55 na frente, ou null. */
  whatsapp: string | null;
  endereco: string | null;
  /** Minimo em minutos entre ensaios externos consecutivos (0 desliga o aviso). Padrao 60. */
  intervalo_externo_min: number;
  /** Dias em "Aguardando sinal" a partir dos quais o Inicio destaca o ensaio (1 a 60). Padrao 3. */
  prazo_sinal_dias: number;
  modelos: Record<TipoModelo, string>;
}
export const INTERVALO_EXTERNO_PADRAO = 60;
export const PRAZO_SINAL_PADRAO = 3;

export async function lerConfig(banco: Banco, estudioId: string): Promise<ConfigEstudio> {
  return banco.comEstudio(estudioId, async (tx) => {
    const [e] = await tx.consultar<{ nome: string; whatsapp: string | null; endereco: string | null; intervalo_externo_min: number | null; prazo_sinal_dias: number | null }>(
      "select e.nome, c.whatsapp, c.endereco, c.intervalo_externo_min, c.prazo_sinal_dias from estudio e left join config_estudio c on c.estudio_id = e.id where e.id = $1", [estudioId]);
    if (!e) throw new Error("estudio nao encontrado");
    const modelos = { ...MODELOS_PADRAO };
    for (const m of await tx.consultar<{ tipo: TipoModelo; texto: string }>("select tipo, texto from modelo_mensagem")) {
      if (TIPOS_MODELO.includes(m.tipo)) modelos[m.tipo] = m.texto;
    }
    return { nome: e.nome, whatsapp: e.whatsapp, endereco: e.endereco, intervalo_externo_min: e.intervalo_externo_min ?? INTERVALO_EXTERNO_PADRAO, prazo_sinal_dias: e.prazo_sinal_dias ?? PRAZO_SINAL_PADRAO, modelos };
  });
}

export interface EntradaConfig { nome: unknown; whatsapp: unknown; endereco: unknown; modelo_confirmar: unknown; modelo_lembrar: unknown; intervalo_externo?: unknown; prazo_sinal?: unknown }
export type ValidacaoConfig = { ok: true; valor: ConfigEstudio } | { ok: false; erros: Record<string, string> };

export function validarConfig(e: EntradaConfig): ValidacaoConfig {
  const erros: Record<string, string> = {};
  const nome = textoLinha(e.nome, "Nome do estúdio", 120);
  if (!nome.ok) erros.nome = nome.erro;
  else if (nome.valor === "") erros.nome = "Nome do estúdio: informe o nome.";
  let whatsapp: string | null = null;
  if (typeof e.whatsapp === "string" && e.whatsapp.trim() !== "") {
    const w = normalizarWhatsapp(e.whatsapp, "WhatsApp do estúdio");
    if (!w.ok) erros.whatsapp = w.erro; else whatsapp = w.valor;
  }
  const end = textoLongo(e.endereco, "Endereço do estúdio", 300);
  if (!end.ok) erros.endereco = end.erro;
  let intervalo = INTERVALO_EXTERNO_PADRAO;
  if (e.intervalo_externo !== undefined) {
    const t = typeof e.intervalo_externo === "string" ? e.intervalo_externo.trim() : "";
    if (!/^\d{1,3}$/.test(t) || Number(t) > 600) erros.intervalo_externo = "Intervalo mínimo entre ensaios externos: use um número de minutos entre 0 e 600.";
    else intervalo = Number(t);
  }
  let prazo = PRAZO_SINAL_PADRAO;
  if (e.prazo_sinal !== undefined) {
    const t = typeof e.prazo_sinal === "string" ? e.prazo_sinal.trim() : "";
    if (!/^\d{1,2}$/.test(t) || Number(t) < 1 || Number(t) > 60) erros.prazo_sinal = "Prazo do sinal: use um número de dias entre 1 e 60.";
    else prazo = Number(t);
  }
  const modelos = { ...MODELOS_PADRAO };
  for (const tipo of TIPOS_MODELO) {
    const r = validarModelo(e[`modelo_${tipo}`], tipo);
    if (!r.ok) erros[`modelo_${tipo}`] = r.erro; else modelos[tipo] = r.valor;
  }
  if (Object.keys(erros).length > 0) return { ok: false, erros };
  return { ok: true, valor: { nome: (nome as { valor: string }).valor, whatsapp, endereco: end.ok && end.valor !== "" ? end.valor : null, intervalo_externo_min: intervalo, prazo_sinal_dias: prazo, modelos } };
}

/** Grava a configuracao ja validada e audita os campos alterados (so os nomes dos campos, sem o conteudo). */
export async function salvarConfig(banco: Banco, estudioId: string, usuarioId: string, novo: ConfigEstudio): Promise<{ alterados: string[] }> {
  const atual = await lerConfig(banco, estudioId);
  const alterados: string[] = [];
  if (atual.nome !== novo.nome) alterados.push("nome");
  if (atual.whatsapp !== novo.whatsapp) alterados.push("whatsapp");
  if (atual.endereco !== novo.endereco) alterados.push("endereco");
  if (atual.intervalo_externo_min !== novo.intervalo_externo_min) alterados.push("intervalo_externo");
  if (atual.prazo_sinal_dias !== novo.prazo_sinal_dias) alterados.push("prazo_sinal");
  for (const t of TIPOS_MODELO) if (atual.modelos[t] !== novo.modelos[t]) alterados.push(`modelo_${t}`);
  if (alterados.length === 0) return { alterados };
  await banco.comEstudio(estudioId, async (tx) => {
    await tx.executar("update estudio set nome = $2 where id = $1", [estudioId, novo.nome]);
    await tx.executar(
      "insert into config_estudio(whatsapp, endereco, intervalo_externo_min, prazo_sinal_dias) values ($1, $2, $3, $4) on conflict (estudio_id) do update set whatsapp = excluded.whatsapp, endereco = excluded.endereco, intervalo_externo_min = excluded.intervalo_externo_min, prazo_sinal_dias = excluded.prazo_sinal_dias, atualizado_em = now()",
      [novo.whatsapp, novo.endereco, novo.intervalo_externo_min, novo.prazo_sinal_dias]);
    for (const t of TIPOS_MODELO) {
      await tx.executar(
        "insert into modelo_mensagem(tipo, texto) values ($1, $2) on conflict (estudio_id, tipo) do update set texto = excluded.texto, atualizado_em = now()",
        [t, novo.modelos[t]]);
    }
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "config_estudio_alterada", entidade: "estudio", entidadeId: estudioId, detalhes: { campos: alterados } });
  });
  return { alterados };
}
