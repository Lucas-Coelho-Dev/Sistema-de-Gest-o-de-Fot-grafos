// REGISTRO CENTRAL DE ROTAS (TSK-0039). Lista unica e declarada de TODO caminho que a aplicacao atende.
// - O manipulador (nucleo/manipulador.ts) so despacha para um tratador se o caminho casar com uma entrada daqui:
//   rota nao declarada neste arquivo nunca e alcancada.
// - Os arquivos rotas-*.ts leem o caminho somente por casar("<id>", url.pathname); nao ha comparacao/regex solta.
// - A bateria de isolamento (test/isolamento-estudios.test.ts) exige, para cada entrada com dados (grupo "app"),
//   ao menos um cenario de camada 1 que a cite, e audita o codigo-fonte contra este registro.
// Somente APIs Web. Nao importa tratadores (evita ciclo): a ligacao id -> funcao fica em nucleo/manipulador.ts.

// "publica": responde sem sessao a qualquer metodo declarado no proprio tratador (ex.: preferencia de tema); nao toca em banco.
export type GrupoRota = "estatica" | "publica" | "app" | "provas";

export interface EntradaRota {
  id: string;
  grupo: GrupoRota;
  /** Arquivo em src/web/ que atende (so "app"). */
  arquivo?: string;
  /** Funcao exportada que atende (so "app"). */
  funcao?: string;
  padrao: RegExp;
}

/** Ordem = ordem de despacho. Padroes sao disjuntos entre si. */
export const REGISTRO_ROTAS: readonly EntradaRota[] = [
  { id: "saude", grupo: "estatica", padrao: /^\/saude$/ },
  { id: "css", grupo: "estatica", padrao: /^\/assets\/app\.css$/ },
  { id: "fonte-sans", grupo: "estatica", padrao: /^\/assets\/fontes\/InstrumentSans-Variable\.woff2$/ },
  { id: "fonte-serif", grupo: "estatica", padrao: /^\/assets\/fontes\/InstrumentSerif-Regular\.woff2$/ },
  { id: "fonte-serif-it", grupo: "estatica", padrao: /^\/assets\/fontes\/InstrumentSerif-Italic\.woff2$/ },
  { id: "icones", grupo: "estatica", padrao: /^\/assets\/icones\.svg$/ },
  { id: "exemplo", grupo: "estatica", padrao: /^\/exemplo$/ },
  // Landing publica (TSK-0043): sem sessao, sem dados, sem formulario. "/" continua sendo do login/redirecionamento ao painel.
  { id: "apresentacao", grupo: "estatica", padrao: /^\/apresentacao$/ },
  { id: "css-landing", grupo: "estatica", padrao: /^\/assets\/landing\.css$/ },
  { id: "img-landing-inicio", grupo: "estatica", padrao: /^\/assets\/landing\/inicio\.jpg$/ },
  { id: "img-landing-ficha", grupo: "estatica", padrao: /^\/assets\/landing\/ficha\.jpg$/ },
  { id: "img-landing-agenda", grupo: "estatica", padrao: /^\/assets\/landing\/agenda\.jpg$/ },
  { id: "img-landing-mensagem", grupo: "estatica", padrao: /^\/assets\/landing\/mensagem\.jpg$/ },
  // Preferencia de tema (TSK-0050): POST com checagem de origem; grava so o cookie "tema" (lista fechada).
  { id: "tema", grupo: "publica", padrao: /^\/preferencias\/tema$/ },
  { id: "auth", grupo: "app", arquivo: "rotas-auth.ts", funcao: "rotaAuth", padrao: /^\/(?:entrar|sair)?$/ },
  { id: "inicio", grupo: "app", arquivo: "rotas-inicio.ts", funcao: "rotaInicio", padrao: /^\/inicio$/ },
  { id: "auditoria", grupo: "app", arquivo: "rotas-auditoria.ts", funcao: "rotaAuditoria", padrao: /^\/auditoria$/ },
  { id: "mensagens", grupo: "app", arquivo: "rotas-mensagens.ts", funcao: "rotaMensagens", padrao: /^\/ensaios\/([0-9a-f-]{36})\/mensagem\/(confirmar|lembrar)$/ },
  { id: "configuracao", grupo: "app", arquivo: "rotas-configuracao.ts", funcao: "rotaConfiguracao", padrao: /^\/configuracoes$/ },
  { id: "clientes", grupo: "app", arquivo: "rotas-clientes.ts", funcao: "rotaClientes", padrao: /^\/clientes(?:\/(novo|[0-9a-f-]{36})(\/editar|\/arquivar)?)?$/ },
  { id: "sensivel", grupo: "app", arquivo: "rotas-sensivel.ts", funcao: "rotaSensivel", padrao: /^\/clientes\/([0-9a-f-]{36})\/(saude|consentimentos)$/ },
  { id: "ensaios", grupo: "app", arquivo: "rotas-ensaios.ts", funcao: "rotaEnsaios", padrao: /^\/ensaios\/(novo|[0-9a-f-]{36})(\/status|\/remarcar)?$/ },
  { id: "agenda", grupo: "app", arquivo: "rotas-agenda.ts", funcao: "rotaAgenda", padrao: /^\/agenda$/ },
  { id: "provas", grupo: "provas", padrao: /^\/provas\/p0b(?:\/|$)/ },
];

/** Entrada declarada ou erro: id desconhecido nunca passa em silencio. */
export function entradaDe(id: string): EntradaRota {
  const e = REGISTRO_ROTAS.find((x) => x.id === id);
  if (!e) throw new Error(`rota nao declarada em registro-rotas.ts: ${id}`);
  return e;
}

/** Unica porta de leitura do caminho nos arquivos de rotas. */
export function casar(id: string, pathname: string): RegExpExecArray | null {
  return entradaDe(id).padrao.exec(pathname);
}

/** Primeira entrada declarada que atende o caminho (ou null: 404). */
export function resolverRota(pathname: string): EntradaRota | null {
  return REGISTRO_ROTAS.find((e) => e.padrao.test(pathname)) ?? null;
}
