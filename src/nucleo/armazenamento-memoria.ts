// Adaptador em MEMORIA do armazenamento de objetos (testes e Workers sem disco). Somente APIs Web.
import {
  ErroArmazenamento, hexDe, validarChaveObjeto, validarReserva,
  type ArmazenamentoObjetos, type ObjetoLido, type ResultadoGravacao,
} from "./armazenamento.ts";

export class ArmazenamentoMemoria implements ArmazenamentoObjetos {
  private readonly reservas = new Map<string, number>();
  private readonly objetos = new Map<string, Uint8Array>();

  async reservar(chave: string, bytesReservados: number): Promise<void> {
    this.reservas.set(validarChaveObjeto(chave), validarReserva(bytesReservados));
  }

  async gravar(chave: string, fluxo: ReadableStream<Uint8Array>): Promise<ResultadoGravacao> {
    validarChaveObjeto(chave);
    const limite = this.reservas.get(chave);
    if (limite === undefined) throw new ErroArmazenamento("sem_reserva", "Nao ha reserva para esta chave.");
    if (this.objetos.has(chave)) throw new ErroArmazenamento("ja_existe", "Objeto ja gravado.");
    const partes: Uint8Array[] = [];
    let total = 0;
    const leitor = fluxo.getReader();
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) { await leitor.cancel().catch(() => {}); throw new ErroArmazenamento("fluxo_invalido", "O fluxo deve entregar bytes."); }
      total += value.length;
      if (total > limite) {
        await leitor.cancel().catch(() => {}); // corta: nao le o resto do envio
        throw new ErroArmazenamento("limite_excedido", "Envio acima do tamanho reservado.");
      }
      partes.push(value.slice());
    }
    const dados = new Uint8Array(total);
    let deslocamento = 0;
    for (const p of partes) { dados.set(p, deslocamento); deslocamento += p.length; }
    const sha256 = hexDe(await crypto.subtle.digest("SHA-256", dados));
    // criacao exclusiva: a conferencia e a gravacao ficam no mesmo trecho SINCRONO (sem await entre elas); dois envios simultaneos da
    // mesma chave: so um vence, o outro recebe "ja_existe" e nada do seu conteudo fica gravado
    if (this.objetos.has(chave)) throw new ErroArmazenamento("ja_existe", "Objeto ja gravado.");
    this.objetos.set(chave, dados);
    this.reservas.delete(chave);
    return { bytes: total, sha256 };
  }

  async ler(chave: string): Promise<ObjetoLido | null> {
    const dados = this.objetos.get(validarChaveObjeto(chave));
    if (!dados) return null;
    const copia = dados.slice();
    return { bytes: copia.length, fluxo: new ReadableStream<Uint8Array>({ start(c) { c.enqueue(copia); c.close(); } }) };
  }

  async tamanhoReal(chave: string): Promise<number | null> {
    return this.objetos.get(validarChaveObjeto(chave))?.length ?? null;
  }

  async excluir(chave: string): Promise<boolean> {
    validarChaveObjeto(chave);
    this.reservas.delete(chave);
    return this.objetos.delete(chave);
  }
}
