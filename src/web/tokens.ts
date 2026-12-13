// Tokens de cor dos dois temas (DEC-0019/0021). Fonte unica: o CSS do painel e o da landing sao gerados daqui,
// e test/tema.test.ts confere o contraste AA a partir destes mesmos valores. Sem node:, roda em Workers.
export type Tokens = Record<string, string>;

/** Tema escuro: grafite neutro. */
export const TOKENS_ESCUROS: Tokens = {
  "bg-0": "#121212", "bg-1": "#181818", "bg-2": "#1F1F1F", "bg-3": "#2A2A2A",
  "line": "#262626", "line-ui": "#7A7A7A",
  "tx-1": "#EDEDED", "tx-2": "#B0B0B0", "tx-3": "#999999", "tx-dis": "#666666",
  "acc": "#F2612B", "acc-hi": "#FF7A45", "on-acc": "#121212",
  "ok": "#5CCB8A", "warn": "#E5C04B", "err": "#F2777A",
  "focus": "#FFFFFF",
  "nav-bg": "#121212", "nav-vidro": "rgba(18,18,18,.94)",
  "halo": "rgba(255,255,255,.05)", "backdrop": "rgba(0,0,0,.72)",
  "sombra-1": "0 1px 0 rgba(255,255,255,.04) inset,0 1px 2px rgba(0,0,0,.5)",
  "sombra-3": "0 24px 64px -16px rgba(0,0,0,.85)",
};

/** Tema claro: os mesmos tokens do portal (DEC-0021). */
export const TOKENS_CLAROS: Tokens = {
  "bg-0": "#F2F2F2", "bg-1": "#FFFFFF", "bg-2": "#FAFAFA", "bg-3": "#E6E6E6",
  "line": "#DADADA", "line-ui": "#7F7F7F",
  "tx-1": "#1A1A1A", "tx-2": "#4A4A4A", "tx-3": "#626262", "tx-dis": "#9A9A9A",
  "acc": "#C73F14", "acc-hi": "#A8340F", "on-acc": "#FFFFFF",
  "ok": "#1B6E3C", "warn": "#7A4A00", "err": "#B3261E",
  "focus": "#1A1A1A",
  "nav-bg": "rgba(255,255,255,.96)", "nav-vidro": "rgba(255,255,255,.94)",
  "halo": "rgba(0,0,0,.04)", "backdrop": "rgba(0,0,0,.45)",
  "sombra-1": "0 1px 0 rgba(255,255,255,.8) inset,0 1px 2px rgba(0,0,0,.12)",
  "sombra-3": "0 24px 64px -16px rgba(0,0,0,.35)",
};

export const declaracoes = (t: Tokens): string => Object.entries(t).map(([k, v]) => `--${k}:${v}`).join(";");

/**
 * Regras de tema. O servidor sempre escreve data-tema="automatico|claro|escuro" no <html>.
 * Sem o atributo (paginas antigas) vale o escuro. "automatico" segue prefers-color-scheme.
 * invertidas: seletor das secoes da landing que usam o tema OPOSTO ao da pagina (alternancia claro/escuro).
 */
export function cssTemas(invertidas?: string): string {
  const e = declaracoes(TOKENS_ESCUROS);
  const c = declaracoes(TOKENS_CLAROS);
  const base = `:root{color-scheme:dark;${e}}
:root[data-tema="claro"]{color-scheme:light;${c}}
@media (prefers-color-scheme:light){:root[data-tema="automatico"]{color-scheme:light;${c}}}
`;
  if (!invertidas) return base;
  return `${base}${invertidas}{color-scheme:light;${c}}
:root[data-tema="claro"] ${invertidas}{color-scheme:dark;${e}}
@media (prefers-color-scheme:light){:root[data-tema="automatico"] ${invertidas}{color-scheme:dark;${e}}}
`;
}

/** Seletor de tema (formulario sem JS): marca o botao do tema atual so por CSS, a partir do data-tema do <html>. */
export const CSS_SELETOR_TEMA = `
.tema-form{margin:0;border:0;padding:0;min-width:0}
.tema-form fieldset{margin:0;border:0;padding:0;min-width:0}
.tema-form legend{padding:0;margin:0 0 var(--s-2);font-weight:600}
.tema-opcoes{display:flex;flex-wrap:wrap;gap:var(--s-2)}
.tema-op{display:inline-flex;align-items:center;justify-content:center;gap:var(--s-1);min-height:44px;min-width:44px;padding:0 var(--s-4);border-radius:var(--r-2);border:1px solid var(--line-ui);background:transparent;color:var(--tx-1);font:600 .875rem/1 var(--f-ui);cursor:pointer}
.tema-op:hover{background:var(--bg-3)}
:root[data-tema="automatico"] .tema-op[value="automatico"],:root[data-tema="claro"] .tema-op[value="claro"],:root[data-tema="escuro"] .tema-op[value="escuro"]{background:var(--bg-3);border-color:var(--tx-1)}
:root[data-tema="automatico"] .tema-op[value="automatico"]::after,:root[data-tema="claro"] .tema-op[value="claro"]::after,:root[data-tema="escuro"] .tema-op[value="escuro"]::after{content:" (atual)";font-weight:400}
`;
