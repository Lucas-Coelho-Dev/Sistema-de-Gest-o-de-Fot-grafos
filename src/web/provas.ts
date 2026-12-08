// Rotas de prova tecnica (somente com PROVAS=1). Nao fazem parte do produto.
import { CSP } from "./seguranca.ts";

export const NOME_IMAGEM = /^\d{3}$/;
export const NOME_SCRIPT = /^(p0b-pagina|p0b-proc|p0b-worker)\.js$/;

/** Leitor injetado pelo adaptador: "imagens/001" ou "js/p0b-proc.js". Devolve null se nao existe. */
export interface Provas {
  ler(recurso: string): Promise<Uint8Array | null>;
}

const BASE = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  // permite measureUserAgentSpecificMemory (exige isolamento de origem)
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  "cross-origin-resource-policy": "same-origin",
};

const PAGINA = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Prova P0-B - prévia com marca d'água</title>
<link rel="stylesheet" href="/assets/app.css">
</head>
<body>
<main>
<h1>Prova P0-B: prévia com marca d'água no navegador</h1>
<p>Processa as imagens sintéticas (6000 x 4000, ~25 MB) uma por vez: decodifica, reduz para 2048 px, aplica a marca e gera JPEG. Nada é enviado para fora.</p>
<p><label><input type="checkbox" id="usar-worker" checked> Usar Web Worker</label>
 &nbsp; <label>Fotos: <input type="number" id="qtd" value="40" min="1" max="40"></label></p>
<p><button class="btn" id="iniciar" type="button">Iniciar</button> <span id="estado" role="status">Aguardando.</span></p>
<h2>Máquina e navegador</h2>
<pre id="maquina"></pre>
<h2>Resumo</h2>
<table><tbody id="resumo"></tbody></table>
<h2>Por foto (tempos em ms, tamanhos em MB)</h2>
<table>
<thead><tr><th>Foto</th><th>Buscar</th><th>Decodificar</th><th>Reduzir+marca</th><th>Codificar</th><th>Processar</th><th>Total</th><th>Prévia MB</th><th>Heap MB</th></tr></thead>
<tbody id="corpo"></tbody>
</table>
<h2>JSON (window.__p0b)</h2>
<textarea id="json" rows="8" cols="80" readonly></textarea>
</main>
<script src="/provas/p0b/p0b-proc.js"></script>
<script src="/provas/p0b/p0b-pagina.js"></script>
</body>
</html>
`;

const TEXTO = { "content-type": "text/plain; charset=utf-8", ...BASE };

/** Devolve a resposta da rota de prova, ou null se o caminho nao for de prova. */
export async function rotaProvas(pathname: string, metodo: string, provas: Provas): Promise<Response | null> {
  if (!pathname.startsWith("/provas/p0b")) return null;
  if (metodo !== "GET" && metodo !== "HEAD") return new Response("Metodo nao permitido.", { status: 405, headers: TEXTO });
  const naoEncontrado = () => new Response("Nao encontrado.", { status: 404, headers: TEXTO });
  const corpo = (c: BodyInit | null, tipo: string, extra: Record<string, string> = {}) =>
    new Response(metodo === "HEAD" ? null : c, { status: 200, headers: { "content-type": tipo, ...BASE, ...extra } });

  if (pathname === "/provas/p0b") {
    return corpo(PAGINA, "text/html; charset=utf-8", { "content-security-policy": CSP, "x-frame-options": "DENY", "referrer-policy": "no-referrer" });
  }
  let m = /^\/provas\/p0b\/imagens\/([^/]+)\.jpg$/.exec(pathname);
  if (m) {
    if (!NOME_IMAGEM.test(m[1])) return naoEncontrado();
    const bytes = await provas.ler("imagens/" + m[1]);
    return bytes ? corpo(bytes as BodyInit, "image/jpeg") : naoEncontrado();
  }
  m = /^\/provas\/p0b\/([^/]+)$/.exec(pathname);
  if (m && NOME_SCRIPT.test(m[1])) {
    const bytes = await provas.ler("js/" + m[1]);
    return bytes ? corpo(bytes as BodyInit, "text/javascript; charset=utf-8") : naoEncontrado();
  }
  return naoEncontrado();
}
