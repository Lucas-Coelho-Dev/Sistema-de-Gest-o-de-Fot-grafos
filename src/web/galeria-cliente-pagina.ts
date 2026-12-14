// Pagina /galeria da CLIENTE (G09/G10): HTML gerado no servidor, SEM script inline e SEM consulta de fotos. As fotos, a contagem e a selecao vem da
// API v1 pelo modulo /assets/galeria.js. Aqui entra so o que nao depende de dados: aviso honesto, marcacao da grade vazia, tela cheia e revisao.
import { html, bruto } from "./html.ts";
import { CABECA, icone } from "./pagina.ts";
import { MARCADOR_TEMA } from "./tema.ts";

/** Aviso honesto antes da grade: o que a protecao faz e o que NAO faz. Texto unico, conferido pela varredura T3. */
export const TEXTO_AVISO_CLIENTE = "O site não impede print nem foto da tela.";

const CORACAO = bruto('<svg class="ico gal-coracao" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.5s-7.200-4.400-9.200-8.900C1.300 8.300 3.400 4.800 6.800 4.800c1.900 0 3.500 1 4.300 2.400.8-1.400 2.400-2.400 4.300-2.400 3.400 0 5.500 3.500 4 6.800-2 4.500-9.200 8.900-9.200 8.900z"/></svg>');

export function paginaGaleriaCliente(): string {
  return html`<!doctype html>
<html lang="pt-BR" ${bruto(MARCADOR_TEMA)}>
<head>
${bruto(CABECA)}
<meta name="robots" content="noindex, nofollow">
<title>Sua galeria - Primeira Luz</title>
</head>
<body class="gal-corpo">
<a class="skip" href="#main">Ir para as fotos</a>
<div class="gal">
<header class="gal-cabeca"><p class="gal-marca">Primeira Luz</p><h1 id="gal-titulo">Sua galeria</h1></header>
<main id="main">
<div class="alert alert-info" role="note" id="gal-protecao">${icone("info")}<div class="alert-texto"><strong>Estas prévias são só para você escolher.</strong>
Cada foto leva uma marca d'água, o endereço desta galeria é pessoal e as fotos finais, sem marca, chegam na entrega.
O botão direito e o arrastar das fotos estão desligados, mas isso é só um incômodo. ${TEXTO_AVISO_CLIENTE} Por favor, não compartilhe estas imagens.</div></div>
<div id="gal-estado" role="status" aria-live="polite"><p class="muted">Carregando as suas fotos...</p></div>
<noscript><div class="alert alert-warn" role="alert">${icone("aviso")}<div class="alert-texto"><strong>Ligue o JavaScript para ver as fotos.</strong>A galeria precisa dele para mostrar as fotos e guardar as suas escolhas.</div></div></noscript>
<div id="gal-conteudo" hidden>
<div id="gal-area" class="gal-area">
<section class="card gal-barra" aria-labelledby="gal-contador">
<h2 class="sr-only">Sua escolha</h2>
<p id="gal-contador" class="gal-contador" role="status">0 de 0 escolhidas</p>
<progress id="gal-progresso" class="gal-progresso" max="1" value="0" aria-label="Quanto do pacote já foi escolhido"></progress>
<p id="gal-dica" class="muted"></p>
<p id="gal-enviada" class="alert alert-ok gal-enviada" role="status" hidden></p>
<p id="gal-entrega" class="alert alert-ok" hidden><a href="/galeria/entrega"><strong>Suas fotos finais estão liberadas.</strong> Toque aqui para baixar.</a></p>
<div class="actions"><button type="button" class="btn" id="gal-revisar-abrir">Revisar e enviar</button>
<button type="button" class="btn btn-secondary" id="gal-escuro" aria-pressed="false">Ver no escuro</button></div>
</section>
<p id="gal-vazia" class="muted" hidden>Ainda não há fotos prontas nesta galeria.</p>
<ul id="gal-grade" class="gal-grade" aria-label="Fotos da galeria"></ul>
</div>
<div id="gal-aviso" class="alert gal-aviso" role="status" hidden></div>
<p id="gal-anuncio" class="sr-only" role="status" aria-live="polite"></p>
</div>
</main>
</div>

<dialog id="gal-ver" class="gal-ver" aria-label="Foto em tela cheia">
<div class="gal-ver-topo"><p id="gal-ver-contador" class="gal-ver-contador" aria-live="polite">Foto</p><button type="button" class="btn btn-secondary" id="gal-ver-fechar">Fechar</button></div>
<div class="gal-ver-palco" id="gal-ver-palco">
<button type="button" class="gal-nav gal-nav-ant" id="gal-ver-ant" aria-label="Foto anterior">${icone("esq")}</button>
<img id="gal-ver-img" class="gal-ver-img" alt="" draggable="false">
<button type="button" class="gal-nav gal-nav-prox" id="gal-ver-prox" aria-label="Próxima foto">${icone("dir")}</button>
</div>
<div class="gal-ver-pe"><span id="gal-ver-extra" class="gal-extra gal-extra-ver" hidden>Extra</span>
<button type="button" class="btn gal-fav-ver gal-fav" id="gal-ver-fav" aria-pressed="false">${CORACAO}<span class="gal-fav-txt">Escolher</span></button></div>
</dialog>

<dialog id="gal-revisar" class="gal-revisar" aria-labelledby="gal-revisar-titulo">
<h2 id="gal-revisar-titulo">Revisar a sua seleção</h2>
<p id="gal-revisar-resumo"></p>
<ul id="gal-revisar-lista" class="gal-revisar-lista" aria-label="Fotos escolhidas"></ul>
<div class="alert alert-warn" role="note">${icone("aviso")}<div class="alert-texto"><strong>Depois de enviar, não dá para mudar.</strong>As fotos escolhidas ficam travadas e a sua fotógrafa recebe a lista.</div></div>
<div class="choice"><input type="checkbox" id="gal-revisar-confirma"><label for="gal-revisar-confirma">Conferi as fotos e quero enviar esta escolha</label></div>
<p id="gal-revisar-erro" class="error-msg" role="alert" hidden></p>
<div class="actions"><button type="button" class="btn btn-secondary" id="gal-revisar-voltar">Voltar e rever</button><button type="button" class="btn" id="gal-revisar-enviar">Enviar a seleção</button></div>
</dialog>
<script type="module" src="/assets/galeria.js"></script>
</body>
</html>
`.valor;
}
