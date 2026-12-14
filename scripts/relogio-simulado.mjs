// Auxiliar de teste (TSK-0074): simula "hoje" sem mudar o produto. Uso:
//   RELOGIO_SIMULADO=2026-12-12T15:00:00Z node --import ./scripts/relogio-simulado.mjs --test test/agenda.test.ts
const alvo = Date.parse(process.env.RELOGIO_SIMULADO ?? "");
if (Number.isNaN(alvo)) throw new Error("Defina RELOGIO_SIMULADO com uma data ISO, ex.: 2026-12-12T15:00:00Z");
const Real = Date;
const delta = alvo - Real.now();
globalThis.Date = class extends Real {
  constructor(...a) { if (a.length === 0) super(Real.now() + delta); else super(...a); }
  static now() { return Real.now() + delta; }
};
