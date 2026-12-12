import type { Autenticacao } from "./autenticacao.ts";
import type { Banco } from "./banco.ts";
import type { ArmazenamentoObjetos } from "./armazenamento.ts";
import type { ChavesLinks } from "./links-assinados.ts";
import type { ParametrosCliente } from "./galeria-cliente.ts";

// Configuracao do nucleo. Somente APIs Web: proibido importar modulos do Node aqui.
export const HOST_PADRAO = "127.0.0.1";
export const PORTA_PADRAO = 4320;

export interface Configuracao {
  porta: number;
  /** Rotas de prova tecnica: so existem quando o adaptador injeta o leitor (PROVAS=1). */
  /** Login/sessao: as rotas /entrar, /sair e /inicio so existem quando informado. */
  autenticacao?: Autenticacao;
  /** Banco de dados das telas protegidas (configuracao, clientes). Sempre acessado por comEstudio com o estudio da sessao. */
  banco?: Banco;
  /** Marca o cookie de sessao como Secure. Obrigatorio na Fase 2 (https); em 127.0.0.1 (http) fica desligado. */
  cookieSeguro?: boolean;
  /** Numero do WhatsApp de contato da landing (so digitos, 10 a 15; vem da variavel WHATSAPP_CONTATO no adaptador). Vazio ou invalido: os botoes somem. */
  whatsappContato?: string;
  /** Rota /arquivos/<token> (fotos): so existe quando informado (exige tambem `banco`). `agora` permite relogio simulado nos testes. */
  arquivos?: { armazenamento: ArmazenamentoObjetos; chaves: ChavesLinks; agora?: () => Date };
  /** Link/sessao da cliente (G07): validades configuraveis (padroes da DEC-0025: link 30 dias, sessao 7 dias sem uso, bloqueio 15 min). Exige `arquivos` (chave do codigo). */
  galeriaCliente?: Partial<ParametrosCliente>;
  /** Endereco publico para montar o link enviado a cliente (sem barra final). Padrao: http://127.0.0.1:<porta>; na Fase 2, o dominio https. */
  urlPublica?: string;
  provas?: { ler(recurso: string): Promise<Uint8Array | null> };
}

export function lerPorta(valor: string | undefined): number {
  if (valor === undefined || valor === "") return PORTA_PADRAO;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error(`PORTA invalida: ${valor}`);
  }
  return n;
}

/** Hosts aceitos no cabecalho Host (protecao contra DNS rebinding e acesso pela rede). */
export function hostsPermitidos(porta: number): string[] {
  return [`127.0.0.1:${porta}`, `localhost:${porta}`];
}
