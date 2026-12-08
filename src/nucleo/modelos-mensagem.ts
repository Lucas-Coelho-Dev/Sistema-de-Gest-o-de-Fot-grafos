// Modelos de mensagem de WhatsApp com variaveis {nome_cliente}. So texto: nada e interpretado como HTML ou codigo.
// Somente APIs Web: proibido node: aqui.
import { textoLongo, type Resultado } from "./validacao.ts";

export const TIPOS_MODELO = ["confirmar", "lembrar"] as const;
export type TipoModelo = (typeof TIPOS_MODELO)[number];

export const VARIAVEIS = ["nome_cliente", "data", "hora", "local", "nome_estudio"] as const;
export type Variavel = (typeof VARIAVEIS)[number];

export const ROTULO_MODELO: Record<TipoModelo, string> = { confirmar: "Confirmar ensaio", lembrar: "Lembrar do ensaio" };
export const DESCRICAO_VARIAVEL: Record<Variavel, string> = {
  nome_cliente: "nome da cliente", data: "data do ensaio", hora: "hora do ensaio", local: "local do ensaio", nome_estudio: "nome do estúdio",
};

export const MODELOS_PADRAO: Record<TipoModelo, string> = {
  confirmar: "Olá, {nome_cliente}! Seu ensaio no {nome_estudio} está agendado para {data} às {hora}, em {local}. Pode confirmar presença?",
  lembrar: "Oi, {nome_cliente}! Passando para lembrar do seu ensaio em {data} às {hora}, em {local}. Qualquer dúvida, é só responder aqui.",
};

export const LIMITE_MODELO = 1000;

const TRECHO = /\{([^{}]*)\}/g;

/** Nomes entre chaves usados no texto, na ordem, sem repetir. */
export function variaveisUsadas(texto: string): string[] {
  return [...new Set([...texto.matchAll(TRECHO)].map((m) => m[1]))];
}

/** Valida o modelo antes de salvar: tamanho, caracteres e variaveis conhecidas. */
export function validarModelo(bruto: unknown, tipo: TipoModelo): Resultado<string> {
  const rotulo = `Modelo "${ROTULO_MODELO[tipo]}"`;
  const r = textoLongo(bruto, rotulo, LIMITE_MODELO);
  if (!r.ok) return r;
  if (r.valor === "") return { ok: false, erro: `${rotulo}: escreva a mensagem (não pode ficar vazio).` };
  const desconhecidas = variaveisUsadas(r.valor).filter((v) => !(VARIAVEIS as readonly string[]).includes(v));
  if (desconhecidas.length > 0) {
    return { ok: false, erro: `${rotulo}: variável desconhecida ${desconhecidas.map((v) => `{${v}}`).join(", ")}. Use só: ${VARIAVEIS.map((v) => `{${v}}`).join(", ")}.` };
  }
  if (/[{}]/.test(r.valor.replace(TRECHO, ""))) return { ok: false, erro: `${rotulo}: há uma chave { ou } sozinha. Variáveis têm o formato {nome_cliente}.` };
  return r;
}

/**
 * Troca as variaveis pelos dados em UMA passada (um valor que contenha "{data}" nao e expandido de novo).
 * Variavel sem dado fica como esta no texto e e listada em `faltando` (o sistema avisa antes de abrir o WhatsApp).
 * O resultado e texto puro: quem exibe escapa o HTML, quem monta o link codifica a URL.
 */
export function renderizarModelo(modelo: string, dados: Partial<Record<Variavel, string | null | undefined>>): { texto: string; faltando: Variavel[] } {
  const faltando: Variavel[] = [];
  const texto = modelo.replace(TRECHO, (trecho, nome: string) => {
    if (!(VARIAVEIS as readonly string[]).includes(nome)) return trecho;
    const v = dados[nome as Variavel];
    if (typeof v !== "string" || v.trim() === "") {
      if (!faltando.includes(nome as Variavel)) faltando.push(nome as Variavel);
      return trecho;
    }
    return v;
  });
  return { texto, faltando };
}
