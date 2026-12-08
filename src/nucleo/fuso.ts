// Fuso America/Sao_Paulo: converte data + hora digitadas (horario de Sao Paulo) em instante UTC e de volta.
// Somente APIs Web (Intl). O banco guarda instantes (timestamptz); a tela mostra sempre o horario de Sao Paulo.
const FUSO = "America/Sao_Paulo";
const FORMATO = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Data (aaaa-mm-dd) e hora (hh:mm) de um instante, no horario de Sao Paulo. */
export function partesSaoPaulo(d: Date): { data: string; hora: string } {
  const p = Object.fromEntries(FORMATO.formatToParts(d).map((x) => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

/** "2026-12-14" + "10:00" no horario de Sao Paulo -> instante. Data ou hora invalida (ou hora inexistente) -> null. */
export function instanteSaoPaulo(data: string, hora: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  const h = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hora);
  if (!d || !h) return null;
  const [a, m, di, hh, mm] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(h[1]), Number(h[2])];
  const civil = new Date(Date.UTC(a, m - 1, di));
  if (civil.getUTCFullYear() !== a || civil.getUTCMonth() !== m - 1 || civil.getUTCDate() !== di) return null;
  const alvo = Date.UTC(a, m - 1, di, hh, mm);
  let t = alvo + 3 * 3600000; // Sao Paulo esta em UTC-3 (sem horario de verao desde 2019); o laco corrige datas antigas
  for (let i = 0; i < 3; i++) {
    const p = partesSaoPaulo(new Date(t));
    const local = Date.UTC(Number(p.data.slice(0, 4)), Number(p.data.slice(5, 7)) - 1, Number(p.data.slice(8, 10)), Number(p.hora.slice(0, 2)), Number(p.hora.slice(3, 5)));
    if (local === alvo) return new Date(t);
    t += alvo - local;
  }
  return null;
}
