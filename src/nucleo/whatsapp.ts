// Mensagens de WhatsApp por link wa.me (US-E1-10). O sistema NUNCA envia nada: so monta o endereco que abre a conversa
// com o texto pronto; a fotografa revisa e toca em enviar no proprio WhatsApp. Somente APIs Web: proibido node: aqui.
import type { Ensaio } from "./ensaios.ts";
import type { ConfigEstudio } from "./estudio-config.ts";
import { partesSaoPaulo } from "./fuso.ts";
import { renderizarModelo, type TipoModelo, type Variavel } from "./modelos-mensagem.ts";

const NUMERO = /^55\d{10,11}$/;

/**
 * Endereco wa.me: numero so com digitos e codigo do pais (55), texto em UTF-8 com porcent (acentos e quebras de linha: %0A).
 * Devolve null se o numero nao for um WhatsApp brasileiro valido (nunca monta link com numero ruim).
 */
export function linkWhatsapp(numero: string, texto: string): string | null {
  const digitos = String(numero).replace(/\D/g, "");
  if (!NUMERO.test(digitos)) return null;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(String(texto).replace(/\r\n?/g, "\n"))}`;
}

export interface MensagemEnsaio { texto: string; faltando: Variavel[]; link: string | null }

/**
 * Monta a mensagem de um ensaio a partir do modelo editavel. Os UNICOS dados usados sao os das variaveis permitidas
 * (nome da cliente, data, hora, local, nome do estudio): dado de saude, observacoes e filhos nunca entram aqui.
 * Variavel sem dado fica visivel no texto e vem em `faltando` (a tela avisa antes de abrir o WhatsApp).
 */
export function montarMensagemEnsaio(
  tipo: TipoModelo,
  ensaio: Pick<Ensaio, "cliente_nome" | "cliente_whatsapp" | "inicio" | "local_tipo" | "endereco">,
  config: Pick<ConfigEstudio, "nome" | "endereco" | "modelos">,
): MensagemEnsaio {
  const { data, hora } = partesSaoPaulo(new Date(ensaio.inicio));
  const local = ensaio.local_tipo === "externo" ? ensaio.endereco : config.endereco;
  const r = renderizarModelo(config.modelos[tipo], {
    nome_cliente: ensaio.cliente_nome,
    data: `${data.slice(8, 10)}/${data.slice(5, 7)}/${data.slice(0, 4)}`,
    hora,
    local: local === null ? null : local.replace(/\s*\n\s*/g, ", "),
    nome_estudio: config.nome,
  });
  return { texto: r.texto, faltando: r.faltando, link: linkWhatsapp(ensaio.cliente_whatsapp, r.texto) };
}
