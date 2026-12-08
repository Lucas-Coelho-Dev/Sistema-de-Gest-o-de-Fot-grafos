// Formatacao pt-BR. Sem dependencia de ICU para data-so e moeda.
const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/;

const FUSO_PADRAO = "America/Sao_Paulo";
const TEM_FUSO = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

/** Dia civil de um instante no fuso America/Sao_Paulo. */
function diaNoFuso(d: Date): [number, number, number] {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: FUSO_PADRAO, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return [Number(p.year), Number(p.month), Number(p.day)];
}

/** "2026-12-07" -> "07/12/2026" (data pura, sem conversao). Instante (Date ou ISO com "T" e fuso) -> dia em America/Sao_Paulo. Invalido -> "". */
export function formatarData(entrada: string | Date): string {
  let a: number, m: number, d: number;
  if (entrada instanceof Date) {
    if (Number.isNaN(entrada.getTime())) return "";
    [a, m, d] = diaNoFuso(entrada);
  } else if (typeof entrada === "string" && /^\d{4}-\d{2}-\d{2}T/.test(entrada) && TEM_FUSO.test(entrada)) {
    const inst = new Date(entrada);
    if (Number.isNaN(inst.getTime())) return "";
    [a, m, d] = diaNoFuso(inst);
  } else {
    const r = DATA_ISO.exec(entrada);
    if (!r) return "";
    a = Number(r[1]); m = Number(r[2]); d = Number(r[3]);
    const t = new Date(Date.UTC(a, m - 1, d));
    if (t.getUTCFullYear() !== a || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return "";
  }
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${String(a).padStart(4, "0")}`;
}

/** Instante ISO (ex.: "2026-12-07T15:30:00Z") -> "07/12/2026 12:30" no fuso informado. */
export function formatarDataHora(iso: string | Date, fuso = "America/Sao_Paulo"): string {
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** Centavos inteiros -> "R$ 1.234,56". Nao aceita fracao (evita erro de ponto flutuante). */
export function formatarMoeda(centavos: number): string {
  if (!Number.isSafeInteger(centavos)) throw new RangeError("formatarMoeda espera centavos inteiros");
  const negativo = centavos < 0;
  const abs = Math.abs(centavos);
  const reais = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const cents = String(abs % 100).padStart(2, "0");
  return `${negativo ? "-" : ""}R$ ${reais},${cents}`;
}
