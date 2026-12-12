// Limite de pedidos por SESSAO da cliente (G08, TSK-0060; plano galeria.md secao 11 item 7). Somente APIs Web.
// Janela deslizante em memoria, por chave (o resumo da sessao). Protege o registro de acessos (so insercao) contra enchente por uma sessao.
// LIMITE CONHECIDO: o contador vive no processo (reinicia junto com ele). Na Fase 2 (varias instancias) deve ir para o banco.
export interface ResultadoLimite { ok: boolean; /** segundos ate poder tentar de novo (so quando ok = false) */ esperarSeg: number }

export class LimitePorSessao {
  readonly maximo: number;
  readonly janelaMs: number;
  private readonly agora: () => number;
  private readonly marcas = new Map<string, number[]>();
  constructor(maximo: number, janelaMs: number, agora: () => number = () => Date.now()) {
    if (!Number.isInteger(maximo) || maximo < 1) throw new RangeError("maximo invalido");
    if (!Number.isInteger(janelaMs) || janelaMs < 1000) throw new RangeError("janela invalida");
    this.maximo = maximo; this.janelaMs = janelaMs; this.agora = agora;
  }
  /** Conta um pedido da chave. ok = false: passou do limite (o pedido NAO e contado). */
  tentar(chave: string): ResultadoLimite {
    const t = this.agora();
    const corte = t - this.janelaMs;
    const lista = (this.marcas.get(chave) ?? []).filter((x) => x > corte);
    if (lista.length >= this.maximo) {
      this.marcas.set(chave, lista);
      return { ok: false, esperarSeg: Math.max(1, Math.ceil((lista[0] + this.janelaMs - t) / 1000)) };
    }
    lista.push(t);
    this.marcas.set(chave, lista);
    if (this.marcas.size > 5000) this.limpar(corte);
    return { ok: true, esperarSeg: 0 };
  }
  private limpar(corte: number): void {
    for (const [k, v] of this.marcas) if (v.length === 0 || v[v.length - 1] <= corte) this.marcas.delete(k);
  }
}
