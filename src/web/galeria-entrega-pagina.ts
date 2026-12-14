// Pagina /galeria/entrega da CLIENTE (G12, TSK-0064): entrega das fotos finais em alta (design/portal/entregas.html). HTML gerado no servidor, SEM script
// inline e SEM consulta: tudo vem da API v1 (/api/v1/cliente/entrega) pelo modulo /assets/entrega.js. Sem ZIP (DEC-0010): cada foto e baixada
// por um link novo; "Baixar todas" baixa uma a uma, em sequencia.
import { html, bruto } from "./html.ts";
import { CABECA, icone } from "./pagina.ts";
import { MARCADOR_TEMA } from "./tema.ts";

export function paginaEntregaCliente(): string {
  return html`<!doctype html>
<html lang="pt-BR" ${bruto(MARCADOR_TEMA)}>
<head>
${bruto(CABECA)}
<meta name="robots" content="noindex, nofollow">
<title>Suas fotos finais - Primeira Luz</title>
</head>
<body class="gal-corpo">
<a class="skip" href="#main">Ir para as fotos finais</a>
<div class="gal">
<header class="gal-cabeca"><p class="gal-marca">Primeira Luz</p><h1 id="ent-titulo">Suas fotos finais</h1>
<p><a href="/galeria" id="ent-voltar" class="ent-voltar">Voltar para a galeria</a></p></header>
<main id="main">
<div id="ent-estado" role="status" aria-live="polite"><p class="muted">Carregando as suas fotos finais...</p></div>
<noscript><div class="alert alert-warn" role="alert">${icone("aviso")}<div class="alert-texto"><strong>Ligue o JavaScript para baixar as fotos.</strong>A página precisa dele para pedir cada download.</div></div></noscript>
<div id="ent-conteudo" hidden>
<section class="card" aria-labelledby="ent-prazo-t">
<h2 id="ent-prazo-t" class="sr-only">Prazo para baixar</h2>
<p id="ent-prazo" class="ent-prazo">Baixe até</p>
<p id="ent-dias" class="muted"></p>
<div class="alert alert-warn" role="note">${icone("aviso")}<div class="alert-texto"><strong>Baixe e guarde uma cópia.</strong>Passado o prazo, os arquivos são apagados e não será possível baixar de novo por aqui. Se precisar de mais tempo, fale com o seu estúdio antes.</div></div>
<div class="actions"><button type="button" class="btn" id="ent-todas">Baixar todas, uma a uma</button></div>
<p id="ent-progresso" class="muted" role="status" aria-live="polite"></p>
<p class="muted small">Cada foto é baixada separadamente (sem arquivo ZIP). Se o navegador perguntar, permita vários downloads deste endereço.</p>
</section>
<div id="ent-aviso" class="alert gal-aviso" role="status" hidden></div>
<section class="card" aria-labelledby="ent-fotos-t"><h2 id="ent-fotos-t">Fotos finais</h2>
<p id="ent-vazia" class="muted" hidden>Nenhuma foto final disponível para baixar agora.</p>
<ul id="ent-lista" class="ent-lista" aria-label="Fotos finais para baixar"></ul></section>
</div>
</main>
</div>
<script type="module" src="/assets/entrega.js"></script>
</body>
</html>
`.valor;
}
