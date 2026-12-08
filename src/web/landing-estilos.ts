// CSS da landing /apresentacao (TSK-0043). Camara Escura v3 (DEC-0019/0021): secoes alternam escuro e claro com os tokens aprovados;
// o ambar aparece so no botao principal (um por secao). Sem estilos inline: tudo em classes. Fontes e icones locais.
import { cssTemas, CSS_SELETOR_TEMA } from "./tokens.ts";

export const CSS_LANDING = `
@font-face{font-family:"Instrument Sans";src:url("/assets/fontes/InstrumentSans-Variable.woff2") format("woff2");font-weight:400 700;font-stretch:75% 100%;font-display:swap}
@font-face{font-family:"Instrument Serif";src:url("/assets/fontes/InstrumentSerif-Regular.woff2") format("woff2");font-weight:400;font-style:normal;font-display:swap}

:root{
  --f-display:"Instrument Serif",Georgia,"Times New Roman",serif;
  --f-ui:"Instrument Sans","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;
  --s-1:4px;--s-2:8px;--s-3:12px;--s-4:16px;--s-5:24px;--s-6:32px;--s-7:48px;--s-8:64px;--s-9:96px;
  --r-1:6px;--r-2:10px;--r-3:16px;
  --ease:cubic-bezier(.2,.7,.2,1);
  --pad:20px;
  --sa-t:env(safe-area-inset-top,0px);--sa-r:env(safe-area-inset-right,0px);--sa-b:env(safe-area-inset-bottom,0px);--sa-l:env(safe-area-inset-left,0px);
}
${cssTemas(".sec-claro")}
@media (min-width:768px){:root{--pad:32px}}
@media (min-width:1280px){:root{--pad:48px}}

*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth;scroll-padding-top:calc(72px + var(--sa-t));background:var(--bg-0)}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
body{margin:0;font:400 1rem/1.6 var(--f-ui);color:var(--tx-1);background:var(--bg-0);overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
h1,h2,h3{margin:0 0 var(--s-3);text-wrap:balance}
h1{font:400 clamp(2.5rem,1.6rem + 4.4vw,4.75rem)/1.02 var(--f-display);letter-spacing:-.02em}
h2{font:400 clamp(2rem,1.4rem + 2.6vw,3.25rem)/1.08 var(--f-display);letter-spacing:-.015em}
h3{font:600 1.125rem/1.3 var(--f-ui)}
p{margin:0 0 var(--s-4);text-wrap:pretty}
a{color:inherit;text-underline-offset:3px;text-decoration-color:var(--line-ui)}
a:hover{text-decoration-color:currentColor}
:focus-visible{outline:3px solid var(--focus);outline-offset:3px;border-radius:var(--r-1)}
ul{margin:0;padding:0;list-style:none}
img{display:block;max-width:100%;height:auto}
.ico{width:22px;height:22px;flex:none;fill:currentColor}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:-999px;top:0;z-index:100;background:var(--bg-3);color:var(--tx-1);padding:var(--s-3) var(--s-4);border:2px solid var(--focus)}
.skip:focus{left:var(--s-2);top:calc(var(--s-2) + var(--sa-t))}

/* secoes alternadas */
.sec{background:var(--bg-0);color:var(--tx-1);padding:var(--s-8) 0}
@media (min-width:768px){.sec{padding:var(--s-9) 0}}
.wrap{width:100%;max-width:1160px;margin:0 auto;padding:0 calc(var(--pad) + var(--sa-r)) 0 calc(var(--pad) + var(--sa-l))}
.sec-cab{max-width:46rem;margin-bottom:var(--s-7)}
.kicker{display:block;margin:0 0 var(--s-3);font:600 .8125rem/1.3 var(--f-ui);letter-spacing:.08em;text-transform:uppercase;color:var(--tx-2)}
.lead{font-size:clamp(1.0625rem,1rem + .4vw,1.25rem);color:var(--tx-2);line-height:1.55}
.muted{color:var(--tx-2)}
.small{font-size:.875rem}

/* botoes: .btn = acao principal ambar (um por secao); .btn-secondary neutro */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--s-2);min-height:48px;padding:0 var(--s-5);border-radius:var(--r-2);border:1px solid var(--acc);
  background:var(--acc);color:var(--on-acc);font:600 .9375rem/1.2 var(--f-ui);text-decoration:none;text-align:center;cursor:pointer;
  transition:background-color .15s var(--ease),border-color .15s var(--ease),transform .15s var(--ease)}
.btn:hover{background:var(--acc-hi);border-color:var(--acc-hi)}
.btn:active{transform:translateY(1px)}
.btn-secondary{background:transparent;border-color:var(--line-ui);color:var(--tx-1)}
.btn-secondary:hover{background:var(--bg-3);border-color:var(--tx-2)}
.btn-quiet{background:transparent;border-color:transparent;color:var(--tx-1);padding:0 var(--s-3)}
.btn-quiet:hover{background:var(--bg-3);border-color:transparent}
.acoes{display:flex;flex-wrap:wrap;gap:var(--s-3);margin:var(--s-5) 0 0}
@media (max-width:599px){.acoes .btn{flex:1 1 100%}}

/* navbar */
.nav{position:sticky;top:0;z-index:40;background:var(--nav-vidro);border-bottom:1px solid var(--line);padding-top:var(--sa-t);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
.nav-in{display:flex;align-items:center;gap:var(--s-3);min-height:64px}
.marca{font:400 1.625rem/1 var(--f-display);text-decoration:none;color:var(--tx-1);margin-right:auto;white-space:nowrap}
.nav-links{display:none}
.nav-links a{display:inline-flex;align-items:center;min-height:44px;padding:0 var(--s-3);text-decoration:none;color:var(--tx-2);font-size:.9375rem;border-radius:var(--r-2)}
.nav-links a:hover{color:var(--tx-1);background:var(--bg-2)}
.nav-cta{display:none}
.menu{position:relative}
.menu summary{display:inline-flex;align-items:center;gap:var(--s-2);min-height:48px;padding:0 var(--s-3);cursor:pointer;list-style:none;border-radius:var(--r-2);font:600 .9375rem/1 var(--f-ui)}
.menu summary::-webkit-details-marker{display:none}
.menu summary:hover{background:var(--bg-2)}
.menu-painel{position:absolute;right:0;top:calc(100% + var(--s-2));width:min(320px,calc(100vw - 2 * var(--pad)));background:var(--bg-1);border:1px solid var(--line-ui);border-radius:var(--r-3);padding:var(--s-3);box-shadow:var(--sombra-3)}
.menu-painel a:not(.btn){display:flex;align-items:center;min-height:48px;padding:0 var(--s-3);text-decoration:none;border-radius:var(--r-2)}
.menu-painel a:not(.btn):hover{background:var(--bg-2)}
.menu-painel .btn{width:100%;margin-top:var(--s-2)}
@media (min-width:1000px){
  .nav-links{display:flex;gap:var(--s-1)}
  .nav-cta{display:inline-flex}
  .menu{display:none}
}

/* hero */
.hero{padding-top:var(--s-7);overflow:hidden}
@media (min-width:768px){.hero{padding-top:var(--s-8)}}
.hero-grade{display:grid;gap:var(--s-7);align-items:center}
.hero-texto{min-width:0}
.hero .lead{max-width:36rem}
.hero-nome{font:400 1rem/1.5 var(--f-ui);color:var(--tx-2);max-width:32rem}
.hero-piloto{color:var(--tx-2);max-width:36rem}
.selo-hero{display:inline-block;margin:var(--s-5) 0 0;font-size:.875rem;color:var(--tx-2);border:1px solid var(--line);border-radius:999px;padding:var(--s-1) var(--s-4)}
@media (min-width:1000px){.hero-grade{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:var(--s-8)}}

/* moldura de tela de exemplo */
.tela{margin:0;min-width:0}
.tela-moldura{border:1px solid var(--line);border-radius:var(--r-3);background:var(--bg-1);box-shadow:var(--sombra-3);overflow:hidden}
.tela-barra{display:flex;gap:6px;padding:10px 14px;border-bottom:1px solid var(--line);background:var(--bg-2)}
.tela-barra i{width:10px;height:10px;border-radius:50%;background:var(--line-ui);opacity:.6}
.tela img{width:100%;height:auto;background:#121212}
.tela figcaption{margin-top:var(--s-3);font-size:.8125rem;color:var(--tx-2)}

/* uma unica animacao orquestrada: entrada em sequencia do hero */
@keyframes subir{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:no-preference){
  .anim{opacity:0;animation:subir .7s var(--ease) forwards}
  .anim-1{animation-delay:.05s}.anim-2{animation-delay:.18s}.anim-3{animation-delay:.31s}.anim-4{animation-delay:.44s}.anim-5{animation-delay:.6s}
}

/* cartoes e grades */
.grade{display:grid;gap:var(--s-4)}
@media (min-width:700px){.grade-2,.grade-3{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (min-width:1040px){.grade-3{grid-template-columns:repeat(3,minmax(0,1fr))}}
.cartao{background:var(--bg-1);border:1px solid var(--line);border-radius:var(--r-3);padding:var(--s-5);min-width:0}
.cartao p:last-child{margin-bottom:0}
.cartao .ico{width:28px;height:28px;margin-bottom:var(--s-4);color:var(--tx-1)}
.cartao h3{margin-bottom:var(--s-2)}
.cartao p{color:var(--tx-2)}
.cartao-tracejado{background:transparent;border-style:dashed;border-color:var(--line-ui)}
.chip{display:inline-block;margin-left:var(--s-2);padding:2px 10px;border-radius:999px;border:1px solid var(--line-ui);font:600 .75rem/1.5 var(--f-ui);vertical-align:middle;white-space:nowrap;color:var(--tx-2)}
.chip-teste{border-color:var(--ok);color:var(--ok)}
.recurso h3{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s-1) 0}
.recurso .chip{margin-left:0;margin-right:var(--s-2)}
.nota{margin-top:var(--s-6);color:var(--tx-2);max-width:46rem}

/* como funciona */
.passos{counter-reset:p}
.passo{position:relative;display:flex;flex-direction:column;gap:var(--s-3)}
.passo-num{font:400 1.75rem/1 var(--f-display);color:var(--tx-2)}
.passo .tela{margin-top:auto}
.proto{display:flex;align-items:center;justify-content:center;min-height:200px;border:1px dashed var(--line-ui);border-radius:var(--r-3);padding:var(--s-5);text-align:center;color:var(--tx-2);font-size:.9375rem}

/* protecao */
.protecao{display:grid;gap:var(--s-7)}
@media (min-width:1000px){.protecao{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start;gap:var(--s-8)}}
.lista-prot li{display:flex;gap:var(--s-3);padding:var(--s-3) 0;border-top:1px solid var(--line);align-items:flex-start}
.lista-prot li:first-child{border-top:0}
.lista-prot .ico{margin-top:2px;color:var(--ok)}
.aviso{border:1px solid var(--line-ui);border-radius:var(--r-3);padding:var(--s-5);background:var(--bg-1)}
.aviso strong{display:block;margin-bottom:var(--s-2);font-size:1.0625rem}

/* faq */
.faq{max-width:50rem}
.faq details{border-top:1px solid var(--line)}
.faq details:last-child{border-bottom:1px solid var(--line)}
.faq summary{display:flex;justify-content:space-between;align-items:center;gap:var(--s-4);min-height:56px;padding:var(--s-3) 0;cursor:pointer;font:600 1.0625rem/1.35 var(--f-ui);list-style:none}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";font:300 1.75rem/1 var(--f-ui);color:var(--tx-2);flex:none}
.faq details[open] summary::after{content:"\\2212"}
.faq details p{color:var(--tx-2);padding-bottom:var(--s-4);max-width:42rem}

/* chamada final e rodape */
.cta{text-align:left}
.cta .wrap{max-width:860px}
.cta-priv{margin-top:var(--s-5);font-size:.8125rem;color:var(--tx-2)}
.rodape{padding:var(--s-7) 0 calc(var(--s-7) + var(--sa-b));border-top:1px solid var(--line)}
.rodape-grade{display:grid;gap:var(--s-6)}
@media (min-width:768px){.rodape-grade{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}}
.rodape .marca{display:inline-block;margin-bottom:var(--s-3)}
.rodape-links{display:flex;flex-wrap:wrap;gap:var(--s-1) var(--s-4)}
.rodape-links a{display:inline-flex;align-items:center;min-height:44px}
.rodape small{display:block;color:var(--tx-2);margin-top:var(--s-4)}

@media (forced-colors:active){.btn,.cartao,.chip,.tela-moldura{border:1px solid CanvasText}}
.tema-rodape{margin-top:var(--s-5)}
.menu-painel .tema-form{margin-top:var(--s-3);padding:var(--s-3) var(--s-3) 0;border-top:1px solid var(--line)}
${CSS_SELETOR_TEMA}`;
