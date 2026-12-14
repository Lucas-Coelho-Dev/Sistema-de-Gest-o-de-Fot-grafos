// CSS do painel: sistema de design "Camara Escura" v3 (design/sistema/prototipo/tokens.css e componentes.css, DEC-0019/0021),
// produto "Primeira Luz" (DEC-0020). Tema grafite neutro; destaque unico ambar (#F2612B) so em acao principal, favorito e selecao.
// Sem node: para rodar em Workers. Sem estilos inline nas paginas: tudo em classes (CSP sem unsafe-inline).
// Fontes e icones locais (src/web/assets/LEIA-ME.md): /assets/fontes/*.woff2 e /assets/icones.svg.
import { cssTemas, CSS_SELETOR_TEMA, declaracoes, TOKENS_ESCUROS } from "./tokens.ts";

export const CSS_APP = `
@font-face{font-family:"Instrument Sans";src:url("/assets/fontes/InstrumentSans-Variable.woff2") format("woff2");font-weight:400 700;font-stretch:75% 100%;font-display:swap}
@font-face{font-family:"Instrument Serif";src:url("/assets/fontes/InstrumentSerif-Regular.woff2") format("woff2");font-weight:400;font-style:normal;font-display:swap}

:root{
  --f-display:"Instrument Serif",Georgia,"Times New Roman",serif;
  --f-ui:"Instrument Sans","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;
  --t-xs:.75rem; --t-sm:.875rem; --t-md:1rem; --t-lg:1.125rem;
  --t-xl:clamp(1.375rem,1.1rem + 1vw,1.75rem);
  --t-2xl:clamp(1.75rem,1.3rem + 2vw,2.5rem);
  --s-1:4px; --s-2:8px; --s-3:12px; --s-4:16px; --s-5:24px; --s-6:32px; --s-7:48px; --s-8:64px;
  --pad:var(--s-4);
  --tap:48px;
  --r-1:6px; --r-2:10px; --r-3:16px;
  --ease:cubic-bezier(.2,.7,.2,1);
  --dur-1:120ms; --dur-2:220ms;
  --sa-t:env(safe-area-inset-top,0px); --sa-r:env(safe-area-inset-right,0px);
  --sa-b:env(safe-area-inset-bottom,0px); --sa-l:env(safe-area-inset-left,0px);
}
${cssTemas()}
@media (min-width:768px){:root{--pad:var(--s-5)}}
@media (min-width:1280px){:root{--pad:var(--s-6)}}

*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--s-6) + var(--sa-t));background:var(--bg-0)}
body{margin:0;font:400 var(--t-md)/1.55 var(--f-ui);color:var(--tx-1);background:var(--bg-0);overflow-wrap:anywhere;-webkit-tap-highlight-color:transparent;touch-action:manipulation;-webkit-font-smoothing:antialiased}
h1,h2,h3{line-height:1.2;margin:0 0 var(--s-2);font-weight:600;text-wrap:balance}
h1{font:400 var(--t-2xl)/1.05 var(--f-display);letter-spacing:-.02em;margin:0 0 var(--s-4)}
h2{font-size:var(--t-lg)} h3{font-size:var(--t-md)}
p{margin:0 0 var(--s-3);text-wrap:pretty}
a{color:var(--tx-1);text-decoration:underline;text-decoration-color:var(--line-ui);text-underline-offset:3px;text-decoration-thickness:1px}
a:hover{text-decoration-color:currentColor;text-decoration-thickness:2px}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px;border-radius:var(--r-1)}
.voltar{display:inline-flex;align-items:center;gap:var(--s-2);min-height:44px;min-width:44px;margin:0 0 var(--s-2);padding:0 var(--s-3) 0 0;color:var(--tx-2);font:500 var(--t-sm)/1.2 var(--f-ui);text-decoration:none}
.voltar:hover{color:var(--tx-1);text-decoration:underline}
.auth-tema{margin-top:var(--s-5)}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:-999px;top:0;z-index:100;background:var(--bg-3);color:var(--tx-1);padding:var(--s-3) var(--s-4);border:2px solid var(--focus)}
.skip:focus{left:var(--s-2);top:calc(var(--s-2) + var(--sa-t))}
[hidden]{display:none!important}
.muted{color:var(--tx-2)}
.small{font-size:var(--t-sm)}
.ico{width:20px;height:20px;flex:none;fill:currentColor}

/* ---------- estrutura: celular = barra inferior + menu Mais; tablet = trilho de icones; notebook = menu lateral ---------- */
.app{min-height:100vh;min-height:100dvh;display:block}
.content{padding:0 calc(var(--pad) + var(--sa-r)) calc(60px + var(--s-7) + var(--sa-b)) calc(var(--pad) + var(--sa-l));min-width:0;max-width:1200px;margin:0 auto}
.top{display:flex;align-items:center;justify-content:space-between;gap:var(--s-2);min-height:56px;padding:calc(var(--s-1) + var(--sa-t)) 0 var(--s-1)}
.top .studio{font:600 var(--t-sm)/1.3 var(--f-ui);color:var(--tx-2);margin:0}
.nav{position:fixed;left:0;right:0;bottom:0;z-index:30;background:var(--nav-bg);border-top:1px solid var(--line);padding:0 var(--sa-r) var(--sa-b) var(--sa-l)}
.nav ul{list-style:none;margin:0;padding:0;display:flex}
.nav li{flex:1;min-width:0;position:relative;display:flex;justify-content:center}
.nav .brand{display:none}
.nav>ul>li.soon,.nav>ul>li.nav-extra{display:none}
.nav a,.nav summary{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;width:100%;min-height:60px;padding:6px 2px;color:var(--tx-2);text-decoration:none;
  font:500 .6875rem/1.1 var(--f-ui);text-align:center;background:none;border:0;cursor:pointer;list-style:none;
  transition:color var(--dur-1) var(--ease),background-color var(--dur-1) var(--ease)}
.nav a span,.nav summary span{overflow-wrap:normal;font-stretch:88%}
.nav summary::-webkit-details-marker{display:none}
.nav a:hover,.nav summary:hover{color:var(--tx-1);background:var(--bg-2)}
.nav a[aria-current="page"],.nav a.atual{color:var(--tx-1);font-weight:700}
.nav>ul>li>a[aria-current="page"]::before{content:"";position:absolute;top:0;width:24px;height:2px;background:var(--tx-1);border-radius:2px}
.nav details{width:100%}
.nav details[open]>summary{color:var(--tx-1);background:var(--bg-2)}
.nav .mais-lista{display:block;position:absolute;right:var(--s-2);bottom:calc(100% + var(--s-2));width:max-content;min-width:220px;max-width:calc(100vw - 2 * var(--s-2));
  background:var(--bg-1);border:1px solid var(--line-ui);border-radius:var(--r-3);box-shadow:var(--sombra-3);padding:var(--s-1) 0;overflow:hidden}
.nav .mais-lista li{display:block;flex:none}
.nav .mais-lista a,.nav .mais-lista .soon{display:flex;flex-direction:row;justify-content:flex-start;gap:var(--s-3);min-height:var(--tap);padding:0 var(--s-4);font-size:var(--t-sm);text-align:left;border-top:1px solid var(--line)}
.nav .mais-lista li:first-child a,.nav .mais-lista li:first-child.soon{border-top:0}
.nav .mais-lista .soon{align-items:center;color:var(--tx-3)}
/* Anel de foco dentro do menu: usa o token de foco do tema (branco no escuro, #1A1A1A no claro; minimo 3:1) */
.nav :focus-visible{outline:3px solid var(--focus);outline-offset:-3px}
.nav .soon{color:var(--tx-3);font:500 .6875rem/1.1 var(--f-ui)}

@media (min-width:768px){
  .app{display:grid;grid-template-columns:88px minmax(0,1fr)}
  .content{width:100%;padding-bottom:var(--s-7)}
  .nav{position:sticky;top:0;height:100vh;height:100dvh;align-self:start;border-top:0;border-right:1px solid var(--line);
    padding:var(--s-5) var(--s-2) var(--s-4) calc(var(--s-2) + var(--sa-l));display:flex;flex-direction:column;overflow-y:auto}
  .nav>ul{flex-direction:column;gap:var(--s-1);flex:1;align-content:flex-start}
  .nav li{display:block;flex:none}
  .nav>ul>li.nav-extra{display:block}
  .nav>ul>li.soon{display:flex}
  .nav>ul>li.nav-mais{display:none}
  .nav a,.nav .soon{min-height:64px;border-radius:var(--r-2)}
  .nav .soon{flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:6px 2px;text-align:center}
  .nav a[aria-current="page"]{background:var(--bg-2)}
  .nav>ul>li>a[aria-current="page"]::before{left:0;top:18px;width:2px;height:28px}
  .nav .brand{display:flex;justify-content:center;align-items:center;margin:0 0 var(--s-5);font:400 1.75rem/1 var(--f-display);color:var(--tx-1)}
  .nav .brand-nome{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
}
@media (min-width:1280px){
  .app{grid-template-columns:248px minmax(0,1fr)}
  .nav{padding:var(--s-6) var(--s-3) var(--s-4)}
  .nav a,.nav .soon{flex-direction:row;justify-content:flex-start;gap:var(--s-3);min-height:var(--tap);padding:0 var(--s-4);font-size:var(--t-sm);text-align:left}
  .nav>ul>li>a[aria-current="page"]::before{top:12px;height:24px}
  .nav .brand{justify-content:flex-start;padding:0 var(--s-4);font-size:2rem}
  .nav .brand-nome{position:static;width:auto;height:auto;overflow:visible;clip:auto;font:400 1.5rem/1 var(--f-display);margin-left:var(--s-3)}
}

/* ---------- componentes ---------- */
.card{position:relative;background:var(--bg-1);border:1px solid var(--line);border-radius:var(--r-3);padding:var(--s-5);margin-bottom:var(--s-4);min-width:0;box-shadow:var(--sombra-1)}
.card>h2:first-child{margin-bottom:var(--s-3)}
.grid-2{display:grid;gap:0 var(--s-4);min-width:0}
.grid-2>*,.grid-3>*{min-width:0}
@media (min-width:768px){.grid-2{grid-template-columns:repeat(2,minmax(0,1fr))}.grid-3{display:grid;gap:var(--s-4);grid-template-columns:repeat(3,minmax(0,1fr))}}

/* botoes: .btn sem variante = acao principal (unico uso do ambar junto com favorito e selecao) */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--s-2);min-height:var(--tap);min-width:var(--tap);padding:0 var(--s-5);border-radius:var(--r-2);
  border:1px solid var(--acc);background:var(--acc);color:var(--on-acc);font:600 var(--t-sm)/1 var(--f-ui);text-decoration:none;cursor:pointer;
  transition:background-color var(--dur-1) var(--ease),border-color var(--dur-1) var(--ease),color var(--dur-1) var(--ease),transform var(--dur-1) var(--ease)}
.btn:hover{background:var(--acc-hi);border-color:var(--acc-hi);color:var(--on-acc);text-decoration:none}
.btn:active{transform:translateY(1px) scale(.99)}
.btn-secondary{background:var(--bg-2);border-color:var(--line-ui);color:var(--tx-1)}
.btn-secondary:hover{background:var(--bg-3);border-color:var(--tx-2);color:var(--tx-1)}
.btn-danger{background:transparent;border-color:var(--err);color:var(--err)}
.btn-danger:hover{background:var(--err);border-color:var(--err);color:var(--bg-0)}
.btn-danger-solid{background:var(--err);border-color:var(--err);color:var(--bg-0)}
.btn-danger-solid:hover{background:var(--tx-1);border-color:var(--tx-1);color:var(--bg-0)}
.btn-block{width:100%}
.btn-quiet{background:transparent;border-color:transparent;color:var(--tx-2)}
.btn-quiet:hover{background:var(--bg-3);border-color:transparent;color:var(--tx-1)}
.btn[aria-disabled="true"],.btn:disabled{background:var(--bg-2);border-color:var(--line);color:var(--tx-dis);cursor:not-allowed;transform:none}
.actions{display:flex;flex-wrap:wrap;gap:var(--s-3);margin-top:var(--s-4)}
@media (max-width:599px){.actions .btn{flex:1 1 100%}}
.actions+.card,.actions+section,.actions+form{margin-top:var(--s-4)}

.field{margin-bottom:var(--s-4)}
label,.label{display:block;font:500 var(--t-sm)/1.3 var(--f-ui);margin-bottom:var(--s-2);color:var(--tx-1)}
.req{color:var(--err)}
.hint{display:block;color:var(--tx-3);font-size:var(--t-sm);margin-top:var(--s-2)}
input[type=text],input[type=email],input[type=password],input[type=tel],input[type=search],input[type=date],input[type=time],input[type=number],select,textarea{
  width:100%;min-height:var(--tap);padding:var(--s-3);font:inherit;color:var(--tx-1);background:var(--bg-2);border:1px solid var(--line-ui);border-radius:var(--r-2);
  transition:border-color var(--dur-1) var(--ease),background-color var(--dur-1) var(--ease)}
select,option{background-color:var(--bg-2);color:var(--tx-1)}
textarea{min-height:104px;resize:vertical}
input::placeholder,textarea::placeholder{color:var(--tx-3);opacity:1}
input:hover,select:hover,textarea:hover{border-color:var(--tx-2)}
input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid var(--focus);outline-offset:1px;border-color:var(--focus)}
select:disabled,input:disabled,textarea:disabled{color:var(--tx-dis);background:var(--bg-1);border-color:var(--line);cursor:not-allowed}
[aria-invalid="true"]{border-color:var(--err);border-width:2px}
.error-msg{display:block;color:var(--err);font-weight:600;font-size:var(--t-sm);margin-top:var(--s-2)}
.error-msg::before{content:"Erro: ";font-weight:700}
.choice{display:flex;align-items:center;gap:var(--s-3);min-height:var(--tap);padding:var(--s-1) 0}
.choice input{width:22px;height:22px;flex:none;accent-color:var(--acc);margin:0}
.choice label{margin:0;font-weight:400;flex:1;padding:var(--s-2) 0;font-size:var(--t-md);min-height:var(--tap);display:flex;align-items:center}
fieldset{border:1px solid var(--line);border-radius:var(--r-2);padding:var(--s-3) var(--s-4);margin:0 0 var(--s-4);min-width:0}
legend{font:500 var(--t-sm)/1.3 var(--f-ui);padding:0 var(--s-2)}

/* alerta: icone de forma propria + palavra + borda; nunca so a cor */
.alert{display:flex;gap:var(--s-3);align-items:flex-start;padding:var(--s-4);margin-bottom:var(--s-4);border-radius:var(--r-2);border:1px solid var(--line-ui);border-left-width:4px;background:var(--bg-2);color:var(--tx-1)}
.alert-texto{min-width:0;flex:1}
.alert strong{display:block}
.alert-error{border-color:var(--err)}.alert-error>.ico{color:var(--err)}
.alert-ok{border-color:var(--ok)}.alert-ok>.ico{color:var(--ok)}
.alert-warn{border-color:var(--warn)}.alert-warn>.ico{color:var(--warn)}
.alert-info>.ico{color:var(--tx-2)}
.alert .btn{margin-top:var(--s-2)}

/* chips: texto sempre em tx-1; o estado vai por simbolo (na marcacao) + palavra + cor/estilo da borda, nunca so a cor */
.chip{display:inline-flex;align-items:center;gap:6px;min-height:24px;padding:2px 10px;border-radius:999px;border:1px solid var(--line-ui);background:var(--bg-0);color:var(--tx-1);
  font:500 var(--t-xs)/1.2 var(--f-ui);white-space:nowrap}
.st-confirmado{border-color:var(--ok)}
.st-aguardando{border-color:var(--warn)}
.st-faltou{border-color:var(--err)}
.st-realizado{border-style:double;border-width:3px}
.st-cancelado{color:var(--tx-2);text-decoration:line-through;border-style:dashed}
.where{display:inline-flex;align-items:center;font:600 var(--t-xs)/1.2 var(--f-ui);padding:2px 8px;border-radius:var(--r-1);border:1px solid var(--tx-2);color:var(--tx-1);background:var(--bg-0)}
.where-ext{border-style:dashed}
.sens{background:var(--bg-0);color:var(--tx-1);border:1px solid var(--warn);border-radius:var(--r-1);font:600 var(--t-xs)/1.2 var(--f-ui);padding:2px 8px}

/* listas */
.list{list-style:none;margin:0;padding:0}
.list>li{border-top:1px solid var(--line)}
.list>li:first-child{border-top:0}
.row{display:grid;gap:var(--s-1) var(--s-4);padding:var(--s-3) var(--s-1);min-height:64px;color:var(--tx-1);text-decoration:none;align-items:center;
  transition:background-color var(--dur-1) var(--ease)}
a.row:hover{background:var(--bg-2)}
.row strong{font-size:var(--t-md)}
.row .chip{justify-self:start}
@media (min-width:768px){.row-client{grid-template-columns:2fr 1.2fr 1.4fr auto}}
.list-head{display:none}
@media (min-width:768px){.list-head{display:grid;grid-template-columns:2fr 1.2fr 1.4fr auto;gap:var(--s-4);padding:0 var(--s-1) var(--s-2);color:var(--tx-2);font:600 var(--t-sm)/1.2 var(--f-ui)}}

/* alternar visoes da agenda: selecao neutra (nao ambar) */
.seg{display:flex;gap:2px;margin:0 0 var(--s-4);padding:3px;list-style:none;border:1px solid var(--line-ui);border-radius:var(--r-2);background:var(--bg-1)}
.seg li{flex:1;min-width:0}
.seg a{display:flex;align-items:center;justify-content:center;width:100%;min-height:44px;padding:0 var(--s-3);border-radius:7px;color:var(--tx-2);text-decoration:none;font:600 var(--t-sm)/1 var(--f-ui);
  transition:background-color var(--dur-1) var(--ease),color var(--dur-1) var(--ease)}
.seg a:hover{color:var(--tx-1);background:var(--bg-3)}
.seg a[aria-current="page"]{background:var(--bg-3);color:var(--tx-1);box-shadow:0 0 0 1px var(--line-ui) inset}
.datebar{display:flex;align-items:center;justify-content:space-between;gap:var(--s-2);margin-bottom:var(--s-3)}
.datebar h2{margin:0;text-align:center;flex:1;font:400 var(--t-xl)/1.1 var(--f-display)}

/* agenda: dia */
.slot{display:grid;grid-template-columns:64px 1fr;gap:var(--s-3);padding:var(--s-3) 0;border-top:1px solid var(--line)}
.slot:first-child{border-top:0}
.slot time{font-weight:700;font-variant-numeric:tabular-nums;color:var(--tx-2)}
.slot .ev{display:block;background:var(--bg-1);border:1px solid var(--line-ui);border-left:4px solid var(--tx-1);border-radius:var(--r-2);padding:var(--s-3);color:var(--tx-1);text-decoration:none;min-height:56px;
  transition:background-color var(--dur-1) var(--ease)}
.slot a.ev:hover{background:var(--bg-2)}
.slot .free{color:var(--tx-3);align-self:center}
.ev .meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:var(--s-1)}
/* agenda: semana */
.week{display:grid;gap:var(--s-3)}
.week section{background:var(--bg-1);border:1px solid var(--line);border-radius:var(--r-3);padding:var(--s-3);min-width:0}
.week .today{border:1px solid var(--tx-1);box-shadow:0 0 0 1px var(--tx-1) inset}
.week h3{font-size:var(--t-md)}
@media (min-width:1024px){.week{grid-template-columns:repeat(7,minmax(0,1fr));gap:var(--s-2)}.week section{padding:var(--s-2);min-height:260px}}
.mini{display:block;border:1px solid var(--line-ui);border-left:4px solid var(--tx-1);border-radius:var(--r-1);padding:6px var(--s-2);margin-bottom:6px;font-size:var(--t-sm);color:var(--tx-1);text-decoration:none;min-height:var(--tap);background:var(--bg-0)}
.mini:hover{background:var(--bg-2)}
.mini b{display:block}
.mini-ext,.slot .ev-ext{border-left-style:dashed}
.week h3 a{display:inline-flex;align-items:center;min-height:var(--tap);color:inherit;text-decoration:none}
.week h3 a:hover,.week h3 a:focus-visible{text-decoration:underline}
/* agenda: mes */
.month{width:100%;border-collapse:separate;border-spacing:2px;table-layout:fixed;background:transparent}
.month th{font:600 var(--t-xs)/1.2 var(--f-ui);color:var(--tx-2);padding:var(--s-1) 0;text-align:center}
.month td{background:var(--bg-1);border:1px solid var(--line);border-radius:var(--r-2);vertical-align:top;padding:0;height:56px}
.month td.out{background:transparent;border-color:transparent;color:var(--tx-3)}
.month .day{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:56px;min-width:44px;color:var(--tx-1);text-decoration:none;font-weight:700;gap:2px}
.month .count{font:700 var(--t-xs)/1.4 var(--f-ui);background:var(--bg-3);color:var(--tx-1);border:1px solid var(--line-ui);border-radius:999px;min-width:22px;padding:0 6px;text-align:center}
.month .pills{display:none}
.month td.today{border-color:var(--tx-1);box-shadow:0 0 0 1px var(--tx-1) inset}
/* em 360 px a tabela fica um pouco mais larga para cada dia ter >= 44 px */
@media (max-width:480px){.month{margin:0 -8px;width:calc(100% + 16px)}}
@media (min-width:1024px){
  .month td{height:112px}
  .month .day{flex-direction:row;justify-content:space-between;align-items:flex-start;min-height:44px;padding:6px var(--s-2)}
  .month .pills{display:block;list-style:none;margin:0;padding:0 6px 6px}
  .month .pills li{font-size:var(--t-xs);border-left:4px solid var(--tx-1);background:var(--bg-2);border-radius:4px;padding:1px 6px;margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .month .pills li.ext{border-left-style:dashed}
}

/* login: pagina simples com a marca */
.auth{min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:calc(var(--s-4) + var(--sa-t)) calc(var(--s-4) + var(--sa-r)) calc(var(--s-4) + var(--sa-b)) calc(var(--s-4) + var(--sa-l))}
.auth-caixa{width:100%;max-width:440px}
.auth-marca{font:400 var(--t-2xl)/1 var(--f-display);letter-spacing:-.02em;margin:0 0 var(--s-5);text-align:center}
.auth .card{padding:var(--s-5);margin-bottom:0}
.auth h1{font-size:var(--t-xl)}
.steps{display:flex;gap:var(--s-2);flex-wrap:wrap}
.hist{list-style:none;margin:0;padding:0}
.hist li{border-left:1px solid var(--line-ui);padding:0 0 var(--s-3) var(--s-3);margin-left:6px}
dl.kv{display:grid;grid-template-columns:1fr;gap:2px var(--s-4);margin:0}
dl.kv dt{font:600 var(--t-sm)/1.4 var(--f-ui);color:var(--tx-2)}
dl.kv dd{margin:0 0 var(--s-2)}
dl.kv dd a{display:inline-flex;align-items:center;min-height:var(--tap)}
@media (min-width:600px){dl.kv{grid-template-columns:fit-content(min(200px,40%)) minmax(0,1fr)}dl.kv dd{margin:0 0 6px}}
details>summary{min-height:var(--tap);display:flex;align-items:center;cursor:pointer;font-weight:600;color:var(--tx-1)}
.preview{background:var(--bg-0);border:1px dashed var(--line-ui);border-radius:var(--r-2);padding:var(--s-3);white-space:pre-line}
.note{font-size:var(--t-sm);color:var(--tx-3)}
.actions-topo{margin:0 0 var(--s-4)}

/* ---------- galerias (G03-G06): lista, fotos, envio em lote e "ver como a cliente" ---------- */
.row-gal{grid-template-columns:minmax(0,1fr) auto}
.row>span>a{display:inline-flex;align-items:center;min-height:var(--tap);min-width:var(--tap)}
.gal-despublicada{border-style:dashed;border-color:var(--warn)}
progress{accent-color:var(--tx-1)}
progress.cota{display:block;width:100%;height:14px;margin:0 0 var(--s-2)}
.fotos-grade{list-style:none;margin:0 0 var(--s-3);padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:var(--s-2)}
.foto-item{position:relative;border-radius:var(--r-2);overflow:hidden;background:var(--bg-0);border:1px solid var(--line);min-width:0}
.foto-item img{display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover}
.foto-n{position:absolute;left:6px;bottom:6px;padding:0 6px;border-radius:var(--r-1);background:var(--bg-0);color:var(--tx-1);font:600 var(--t-xs)/1.6 var(--f-ui);border:1px solid var(--line-ui)}
.foto-sem{display:flex;align-items:center;justify-content:center;aspect-ratio:3/2;color:var(--tx-3);font-size:var(--t-sm)}
.soltar{border:2px dashed var(--line-ui);border-radius:var(--r-3);padding:var(--s-5);text-align:center;margin-bottom:var(--s-4)}
.soltar.sobre{border-color:var(--focus);background:var(--bg-2)}
.soltar p{margin-bottom:var(--s-3)}
.envio-lista{list-style:none;margin:0 0 var(--s-4);padding:0}
.envio-item{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--s-1);padding:var(--s-3) 0;border-top:1px solid var(--line)}
.envio-item progress{display:block;width:100%;height:12px}
.envio-nome{font-weight:600;min-width:0}
.envio-item[data-estado="falhou"] .envio-situacao{color:var(--err);font-weight:600}
@media (min-width:700px){.envio-item{grid-template-columns:minmax(0,2fr) minmax(0,3fr) minmax(0,3fr);align-items:center;gap:var(--s-3)}}
.celular{max-width:360px;margin:0 auto var(--s-4);border:2px solid var(--line-ui);border-radius:28px;padding:12px;background:var(--bg-1)}
.celular-tela{border-radius:18px;background:var(--bg-0);padding:var(--s-3);min-height:240px}
.celular-titulo{font:600 var(--t-sm)/1.3 var(--f-ui);margin:0 0 var(--s-3);text-align:center}
.ver-grade{list-style:none;margin:0;padding:0;display:grid;gap:var(--s-2)}
.ver-grade img{display:block;width:100%;height:auto;border-radius:var(--r-1)}

/* ---------- galeria da cliente (G09/G10): grade, tela cheia, revisao ---------- */
.gal{max-width:1200px;margin:0 auto;padding:calc(var(--s-4) + var(--sa-t)) calc(var(--pad) + var(--sa-r)) calc(var(--s-7) + var(--sa-b)) calc(var(--pad) + var(--sa-l));min-width:0}
.gal-cabeca{margin-bottom:var(--s-3)}
.gal-marca{font:400 var(--t-lg)/1 var(--f-display);letter-spacing:-.01em;margin:0 0 var(--s-2);color:var(--tx-2)}
.gal-area{border-radius:var(--r-3);min-width:0}
.gal-escura{color-scheme:dark;background:var(--bg-0);color:var(--tx-1);padding:var(--s-3);${declaracoes(TOKENS_ESCUROS)}}
.gal-barra{margin-bottom:var(--s-4)}
.gal-contador{font:600 var(--t-lg)/1.2 var(--f-ui);margin:0 0 var(--s-2)}
.gal-progresso{display:block;width:100%;height:12px;margin:0 0 var(--s-3);accent-color:var(--acc)}
.gal-enviada{margin:var(--s-3) 0 0}
.gal-aviso{margin-top:var(--s-3)}
.gal-grade{list-style:none;margin:0;padding:0;display:grid;gap:var(--s-2);grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr))}
@media (min-width:768px){.gal-grade{grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr));gap:var(--s-3)}}
.gal-item{position:relative;border-radius:var(--r-2);overflow:hidden;background:var(--bg-1);border:1px solid var(--line);min-width:0}
.gal-item.gal-escolhida{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc)}
.gal-abrir{display:block;width:100%;padding:0;border:0;background:none;color:inherit;cursor:zoom-in;min-height:44px}
.gal-abrir img,.gal-ver-img,.gal-mini img{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.gal-abrir img{display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover}
.gal-item .gal-fav{position:absolute;right:4px;bottom:4px}
.gal-fav{display:inline-flex;align-items:center;justify-content:center;gap:var(--s-2);width:48px;height:48px;min-width:44px;min-height:44px;padding:0;border-radius:999px;border:1px solid var(--line-ui);background:var(--bg-0);color:var(--tx-1);cursor:pointer;font:600 var(--t-sm)/1 var(--f-ui)}
.gal-fav:disabled{cursor:default;opacity:.75}
.gal-fav[aria-pressed="true"]{background:var(--acc);border-color:var(--acc);color:var(--on-acc)}
.gal-fav-ver{width:auto;border-radius:var(--r-2);padding:0 var(--s-5)}
.gal-fav-ver .sr-only{position:static;width:auto;height:auto;clip:auto;overflow:visible}
.gal-coracao{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round}
.gal-fav[aria-pressed="true"] .gal-coracao{fill:currentColor}
.gal-num{position:absolute;left:6px;bottom:6px;padding:0 6px;border-radius:var(--r-1);background:var(--bg-0);color:var(--tx-1);font:600 var(--t-xs)/1.6 var(--f-ui);border:1px solid var(--line-ui)}
.gal-extra{position:absolute;left:6px;top:6px;padding:0 8px;border-radius:999px;background:var(--bg-0);color:var(--tx-1);font:700 var(--t-xs)/1.7 var(--f-ui);border:1px dashed var(--warn)}
.gal-extra-ver{position:static;display:inline-block}
.gal-ver{padding:0;border:0;margin:0;width:100%;max-width:none;height:100vh;height:100dvh;max-height:none;background:var(--bg-0);color:var(--tx-1);overflow:hidden}
.gal-ver[open]{display:grid;grid-template-rows:auto minmax(0,1fr) auto}
.gal-ver::backdrop,.gal-revisar::backdrop{background:var(--backdrop)}
.gal-ver-topo,.gal-ver-pe{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--s-2);padding:var(--s-2) calc(var(--s-3) + var(--sa-r)) var(--s-2) calc(var(--s-3) + var(--sa-l))}
.gal-ver-contador{margin:0;font:600 var(--t-sm)/1.2 var(--f-ui)}
.gal-ver-pe{justify-content:center;padding-bottom:calc(var(--s-2) + var(--sa-b))}
.gal-ver-palco{position:relative;display:flex;align-items:center;justify-content:center;min-height:0;min-width:0;touch-action:pan-y}
.gal-ver-img{display:block;max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain}
.gal-nav{position:absolute;top:50%;transform:translateY(-50%);width:48px;height:48px;min-width:44px;min-height:44px;padding:0;border-radius:999px;border:1px solid var(--line-ui);background:var(--bg-0);color:var(--tx-1);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;opacity:.92}
.gal-nav:disabled{opacity:.35;cursor:default}
.gal-nav-ant{left:4px}.gal-nav-prox{right:4px}
.gal-revisar{width:calc(100% - 2 * var(--s-4));max-width:560px;max-height:calc(100dvh - 2 * var(--s-4));overflow:auto;padding:var(--s-5);border:1px solid var(--line-ui);border-radius:var(--r-3);background:var(--bg-1);color:var(--tx-1)}
.gal-revisar-lista{list-style:none;margin:0 0 var(--s-4);padding:0;display:grid;gap:var(--s-2);grid-template-columns:repeat(auto-fill,minmax(min(100%,96px),1fr))}
.gal-mini{position:relative;border-radius:var(--r-1);overflow:hidden;border:1px solid var(--line);min-width:0}
.gal-mini img{display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover}

/* ---------- painel: selecao, acessos e protecao da galeria (G10/G11) ---------- */
.sel-lista{list-style:none;margin:0;padding:0}
.sel-lista li{display:flex;flex-wrap:wrap;gap:var(--s-2) var(--s-3);align-items:center;padding:var(--s-2) 0;border-top:1px solid var(--line)}
.sel-lista li:first-child{border-top:0}
.sel-n{font-variant-numeric:tabular-nums;color:var(--tx-2);min-width:2.5ch}
.chip-extra{border-style:dashed;border-color:var(--warn)}
.linha-tempo{list-style:none;margin:0;padding:0}
.linha-tempo li{display:grid;grid-template-columns:minmax(0,1fr);gap:2px var(--s-3);padding:var(--s-2) 0;border-top:1px solid var(--line)}
.linha-tempo li:first-child{border-top:0}
.linha-tempo time{color:var(--tx-2);font-variant-numeric:tabular-nums;font-size:var(--t-sm)}
@media (min-width:600px){.linha-tempo li{grid-template-columns:11rem minmax(0,1fr)}}
.protecao-texto{width:100%;min-height:9rem;font:inherit}
.protecao-lista{margin:0 0 var(--s-3);padding-left:20px}
.protecao-lista li{margin-bottom:var(--s-1)}

/* ---------- entrega em alta (G12): painel da fotografa e pagina da cliente ---------- */
.btn-sm{min-height:44px;padding:var(--s-1) var(--s-3);font-size:var(--t-sm)}
.ent-painel-lista{list-style:none;margin:var(--s-3) 0 0;padding:0;display:grid;gap:var(--s-3);grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr))}
.ent-painel-item{border:1px solid var(--line);border-radius:var(--r-2);padding:var(--s-2);min-width:0;background:var(--bg-1)}
.ent-painel-item img{display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover;border-radius:var(--r-1)}
.ent-painel-item details{margin-top:var(--s-2)}
.ent-prazo{font:600 var(--t-xl)/1.2 var(--f-display);margin:0 0 var(--s-2)}
.ent-lista{list-style:none;margin:0;padding:0;display:grid;gap:var(--s-3);grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr))}
@media (min-width:768px){.ent-lista{grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr))}}
.ent-item{position:relative;display:flex;flex-direction:column;gap:var(--s-2);min-width:0;padding:var(--s-2);border:1px solid var(--line);border-radius:var(--r-2);background:var(--bg-1)}
.ent-item img{display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover;border-radius:var(--r-1);-webkit-user-select:none;user-select:none}
.ent-nome{font:600 var(--t-sm)/1.2 var(--f-ui);color:var(--tx-2)}
.ent-baixar{min-height:44px}
.ent-voltar{display:inline-flex;align-items:center;min-height:44px}
#gal-entrega a{display:inline-flex;align-items:center;min-height:44px}

/* sem rolagem horizontal em 360 px */
html,body{max-width:100%;overflow-x:clip}
img,svg,video,canvas{max-width:100%;height:auto}
pre,code{white-space:pre-wrap;overflow-wrap:anywhere}
.tabela-rolavel{max-width:100%;overflow-x:auto}
.lista-erros{margin:var(--s-1) 0 0;padding-left:20px}
.lista-erros a{color:inherit}
.mais-info{margin-top:var(--s-3)}

@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}
}
@media (forced-colors:active){.btn,.chip,.card{border:1px solid CanvasText}}
${CSS_SELETOR_TEMA}`;
