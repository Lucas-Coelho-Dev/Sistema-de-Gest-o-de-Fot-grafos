// REGISTRO CENTRAL DE ROTAS (TSK-0039). Lista unica e declarada de TODO caminho que a aplicacao atende.
// - O manipulador (nucleo/manipulador.ts) so despacha para um tratador se o caminho casar com uma entrada daqui:
//   rota nao declarada neste arquivo nunca e alcancada.
// - Os arquivos rotas-*.ts leem o caminho somente por casar("<id>", url.pathname); nao ha comparacao/regex solta.
// - A bateria de isolamento (test/isolamento-estudios.test.ts) exige, para cada entrada com dados (grupo "app"),
//   ao menos um cenario de camada 1 que a cite, e audita o codigo-fonte contra este registro.
// Somente APIs Web. Nao importa tratadores (evita ciclo): a ligacao id -> funcao fica em nucleo/manipulador.ts.

// "publica": responde sem sessao a qualquer metodo declarado no proprio tratador (ex.: preferencia de tema); nao toca em banco.
// "arquivos": /arquivos/<token> (G02). EXCECAO EXPLICITA: aceita sessao da cliente OU da fotografa; qual vale vem do tipo gravado no
// token assinado, e tudo e reconferido no banco a cada leitura (src/web/arquivos.ts). Nao tem arquivo "rotas-*.ts" nem cenario da
// bateria A x B (e coberta por test/arquivos-assinados.test.ts, que o meta-teste de rotas exige).
// "cliente" (G07): rotas da CLIENTE da galeria (sem login; sessao propria no cookie "galeria_sessao"). Ficam em src/web/rotas-cliente.ts, que NAO
// importa a sessao da fotografa; rotas "app" nao importam a da cliente (meta-teste confere o codigo-fonte). Tratadores em TRATADORES_CLIENTE.
export type GrupoRota = "estatica" | "publica" | "app" | "cliente" | "provas" | "arquivos";

export interface EntradaRota {
  id: string;
  grupo: GrupoRota;
  /** Arquivo em src/web/ que atende (so "app" e "cliente"). */
  arquivo?: string;
  /** Funcao exportada que atende (so "app" e "cliente"). */
  funcao?: string;
  padrao: RegExp;
}

/** Ordem = ordem de despacho. Padroes sao disjuntos entre si. */
export const REGISTRO_ROTAS: readonly EntradaRota[] = [
  { id: "saude", grupo: "estatica", padrao: /^\/saude$/ },
  { id: "css", grupo: "estatica", padrao: /^\/assets\/app\.css$/ },
  { id: "fonte-sans", grupo: "estatica", padrao: /^\/assets\/fontes\/InstrumentSans-Variable\.woff2$/ },
  { id: "fonte-serif", grupo: "estatica", padrao: /^\/assets\/fontes\/InstrumentSerif-Regular\.woff2$/ },
  { id: "icones", grupo: "estatica", padrao: /^\/assets\/icones\.svg$/ },
  // Scripts da galeria do painel (G05/G06): arquivos estaticos declarados (CSP sem inline; o Worker e um arquivo proprio).
  { id: "js-envio-proc", grupo: "estatica", padrao: /^\/assets\/envio-proc\.js$/ },
  { id: "js-envio-worker", grupo: "estatica", padrao: /^\/assets\/envio-worker\.js$/ },
  { id: "js-envio", grupo: "estatica", padrao: /^\/assets\/envio\.js$/ },
  { id: "js-ver", grupo: "estatica", padrao: /^\/assets\/ver\.js$/ },
  // Modulo da galeria da cliente (G09/G10) e botao de copiar do painel (G11): arquivos estaticos (CSP sem inline); nao contem dado nenhum.
  { id: "js-galeria", grupo: "estatica", padrao: /^\/assets\/galeria\.js$/ },
  { id: "js-copiar", grupo: "estatica", padrao: /^\/assets\/copiar\.js$/ },
  // Entrega em alta (G12): modulo da pagina de entrega da cliente e da tela de entrega da fotografa (arquivos estaticos, sem dado nenhum).
  { id: "js-entrega", grupo: "estatica", padrao: /^\/assets\/entrega\.js$/ },
  { id: "js-entrega-painel", grupo: "estatica", padrao: /^\/assets\/entrega-painel\.js$/ },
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
  // Galeria do painel (G03/G06): lista, nova, ficha, editar, publicar, despublicar, "ver como a cliente" (pagina e API JSON). G10/G11: selecao da cliente (+ exportar texto), acessos e protecao (so leitura; o estudio vem da sessao).
  { id: "galerias", grupo: "app", arquivo: "rotas-galerias.ts", funcao: "rotaGalerias", padrao: /^\/galerias(?:\/(nova|[0-9a-f-]{36})(?:\/(editar|publicar|despublicar|excluir|entrega\/liberar|entrega\/prorrogar|entrega\/marcar|entrega|ver\/fotos|ver|link\/revogar|link|selecao\/exportar|selecao|acessos|protecao))?)?$/ },
  // Envio de fotos (G05): reserva, PUT de cada arquivo, concluir, falhar, listar. Os padroes de "galerias" e "fotos" sao disjuntos.
  { id: "fotos", grupo: "app", arquivo: "rotas-fotos.ts", funcao: "rotaFotos", padrao: /^\/galerias\/([0-9a-f-]{36})\/fotos(?:\/([0-9a-f-]{36})(?:\/(alta|previa|miniatura|concluir|falhar|substituir-alta|alta-nova|cancelar-substituicao|excluir))?)?$/ },
  // Cliente da galeria (G07): /g/<token> (pagina e troca por sessao) e /galeria (galeria aberta). QUALQUER coisa depois de "/g/" (token longo, com barras,
  // vazio, malformado) cai aqui e recebe a MESMA resposta de link indisponivel (nunca um 404 diferente): o tratador valida o formato do token e o valor
  // capturado nunca e escrito em resposta, log nem auditoria. Nenhum outro padrao comeca com "/g/".
  { id: "cliente-link", grupo: "cliente", arquivo: "rotas-cliente.ts", funcao: "rotaClienteLink", padrao: /^\/g\/([\s\S]*)$/ },
  { id: "cliente-galeria", grupo: "cliente", arquivo: "rotas-cliente.ts", funcao: "rotaClienteGaleria", padrao: /^\/galeria$/ },
  // API v1 da cliente (G08): JSON versionado, so cookie "galeria_sessao" na Fase 1. O nome do recurso e validado pelo tratador (desconhecido: 404 JSON, depois da sessao).
  // Entrega em alta da cliente (G12): pagina /galeria/entrega (so confere a sessao; os dados vem da API v1, recurso "entrega").
  { id: "cliente-entrega", grupo: "cliente", arquivo: "rotas-cliente.ts", funcao: "rotaClienteEntrega", padrao: /^\/galeria\/entrega$/ },
  { id: "cliente-api", grupo: "cliente", arquivo: "rotas-cliente-api.ts", funcao: "rotaClienteApi", padrao: /^\/api\/v1\/cliente(?:\/([A-Za-z0-9_-]{1,40}))?$/ },
  // Token = dados em base64url (ate 2000 caracteres) + "." + HMAC de 32 bytes em base64url (43 caracteres). Qualquer outro formato: 404.
  { id: "arquivos", grupo: "arquivos", padrao: /^\/arquivos\/([A-Za-z0-9_-]{1,2000}\.[A-Za-z0-9_-]{43})$/ },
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
