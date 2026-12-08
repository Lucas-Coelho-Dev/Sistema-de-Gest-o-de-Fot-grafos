# Assets locais do painel (TSK-0041)

Nada aqui e carregado de CDN. A CSP do app e `default-src 'self'`.

| Item | Origem oficial | Licenca | Arquivo da licenca |
|---|---|---|---|
| Instrument Sans (variavel, wdth+wght) | github.com/Instrument/instrument-sans (fonts/webfonts/InstrumentSans[wdth,wght].woff2) | SIL OFL 1.1 | fontes/OFL-InstrumentSans.txt |
| Instrument Serif Regular e Italic | github.com/Instrument/instrument-serif (fonts/webfonts/) | SIL OFL 1.1 | fontes/OFL-InstrumentSerif.txt |
| Phosphor Icons, peso Light (subconjunto) | github.com/phosphor-icons/core v2.0.8 (assets/light) | MIT | icones/LICENSE-Phosphor-MIT.txt |

Baixados em 08/12/2026. O nucleo do app nao usa `node:`, entao os bytes vao embutidos em
`../assets-embutidos.ts`, gerado por `gerar-assets.ts` a partir destes arquivos:

    node src/web/assets/gerar-assets.ts

O teste `test/assets-locais.test.ts` confere que o arquivo gerado esta em dia.
