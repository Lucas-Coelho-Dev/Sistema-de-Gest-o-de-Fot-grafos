// Modelo de HTML com escape obrigatorio. Todo valor interpolado e escapado,
// exceto o que foi marcado explicitamente com bruto() (so para HTML ja seguro, produzido aqui).
export class HtmlSeguro {
  readonly valor: string;
  constructor(valor: string) { this.valor = valor; }
  toString(): string { return this.valor; }
}

const MAPA: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };

export function escapar(valor: unknown): string {
  return String(valor).replace(/[&<>"'`]/g, (c) => MAPA[c]);
}

/** Marca um trecho como HTML ja seguro. Nunca use com texto vindo de usuario. */
export function bruto(valor: string): HtmlSeguro {
  return new HtmlSeguro(valor);
}

export type Interpolavel = string | number | bigint | boolean | null | undefined | HtmlSeguro | readonly Interpolavel[];

function converter(v: Interpolavel): string {
  if (v === null || v === undefined || v === false || v === true) return "";
  if (v instanceof HtmlSeguro) return v.valor;
  if (Array.isArray(v)) return v.map(converter).join("");
  return escapar(v);
}

/** Template tag: html`<p>${texto}</p>` escapa texto automaticamente. Retorna HtmlSeguro. */
export function html(partes: TemplateStringsArray, ...valores: Interpolavel[]): HtmlSeguro {
  let saida = partes[0];
  for (let i = 0; i < valores.length; i++) saida += converter(valores[i]) + partes[i + 1];
  return new HtmlSeguro(saida);
}
