// Armazenamento de objetos (fotos). Interface do nucleo: SOMENTE APIs Web (proibido importar modulos do Node aqui).
// Fase 1: adaptador de pasta local (adaptadores/local/armazenamento-pasta.ts). Fase 2: R2, passando a MESMA bateria
// de contrato (test/contrato-armazenamento.ts). A chave do objeto e sempre um UUID minusculo gerado pelo sistema; o
// caminho/nome do arquivo e montado SO a partir dela (nunca de texto digitado, nome de arquivo ou campo do token).

/** UUID minusculo no formato 8-4-4-4-12. Sem flags (g/y/m/i): `$` so casa no fim exato do texto. */
export const CHAVE_OBJETO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type CodigoErroArmazenamento = "chave_invalida" | "reserva_invalida" | "sem_reserva" | "limite_excedido" | "ja_existe" | "fluxo_invalido";

export class ErroArmazenamento extends Error {
  readonly codigo: CodigoErroArmazenamento;
  constructor(codigo: CodigoErroArmazenamento, mensagem: string) {
    super(mensagem);
    this.name = "ErroArmazenamento";
    this.codigo = codigo;
  }
}

/** Devolve a chave se for UUID estrito; senao lanca ErroArmazenamento("chave_invalida"). Nunca normaliza nem corta. */
export function validarChaveObjeto(chave: unknown): string {
  if (typeof chave !== "string" || chave.length !== 36 || !CHAVE_OBJETO.test(chave)) {
    throw new ErroArmazenamento("chave_invalida", "Chave de objeto invalida.");
  }
  return chave;
}

/** Tamanho reservado: inteiro seguro e positivo (bytes). */
export function validarReserva(bytes: unknown): number {
  if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes <= 0) {
    throw new ErroArmazenamento("reserva_invalida", "Tamanho reservado invalido.");
  }
  return bytes;
}

export interface ResultadoGravacao {
  /** Bytes realmente recebidos (contados pelo fluxo, nao pelo tamanho declarado). */
  bytes: number;
  /** SHA-256 do conteudo gravado, em hexadecimal minusculo (64 caracteres). */
  sha256: string;
}

export interface ObjetoLido {
  fluxo: ReadableStream<Uint8Array>;
  bytes: number;
}

export interface ArmazenamentoObjetos {
  /** Registra o tamanho maximo aceito para a chave (o valor vem do banco: objeto.bytes_reservados). */
  reservar(chave: string, bytesReservados: number): Promise<void>;
  /**
   * Grava o fluxo ate o tamanho reservado. Passou do limite: o fluxo de origem e CANCELADO, nada fica gravado e o erro
   * e ErroArmazenamento("limite_excedido") (a reserva continua valida para um novo envio). Sem reserva: "sem_reserva".
   * Sucesso: a reserva e consumida; uma chave nao e regravada.
   */
  gravar(chave: string, fluxo: ReadableStream<Uint8Array>): Promise<ResultadoGravacao>;
  /** Conteudo e tamanho, ou null se nao existir. */
  ler(chave: string): Promise<ObjetoLido | null>;
  /** Tamanho real armazenado, ou null se nao existir. */
  tamanhoReal(chave: string): Promise<number | null>;
  /** true se havia objeto e foi removido; false se nao existia (idempotente). */
  excluir(chave: string): Promise<boolean>;
}

export function hexDe(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return [...u].map((b) => b.toString(16).padStart(2, "0")).join("");
}
