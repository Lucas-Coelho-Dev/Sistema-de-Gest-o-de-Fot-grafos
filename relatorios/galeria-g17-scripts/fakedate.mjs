const Real = Date;
const FIXO = Real.parse("2026-12-12T15:00:00Z");
class FakeDate extends Real {
  constructor(...a) { if (a.length === 0) super(FIXO); else super(...a); }
  static now() { return FIXO; }
}
globalThis.Date = FakeDate;
