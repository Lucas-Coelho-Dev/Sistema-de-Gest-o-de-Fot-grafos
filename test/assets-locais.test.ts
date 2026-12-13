// TSK-0041: fontes e icones locais (sem CDN), com licenca, servidos pelo registro central de rotas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { criarManipulador } from "../src/nucleo/manipulador.ts";
import { CSS_APP } from "../src/web/estilos.ts";
import { montar } from "../src/web/assets/gerar-assets.ts";
import { MENU } from "../src/web/pagina.ts";

const RAIZ = join(import.meta.dirname, "..");
const H = { host: "127.0.0.1:4320" };
const m = criarManipulador({ porta: 4320 });
const pedir = (caminho: string, metodo = "GET") => m(new Request(`http://127.0.0.1:4320${caminho}`, { method: metodo, headers: H }));

test("assets-embutidos.ts esta em dia com os arquivos de src/web/assets", () => {
  assert.equal(readFileSync(join(RAIZ, "src/web/assets-embutidos.ts"), "utf8"), montar(), "rode: node src/web/assets/gerar-assets.ts");
});

test("licencas guardadas junto: OFL 1.1 das fontes e MIT do Phosphor", () => {
  for (const f of ["fontes/OFL-InstrumentSans.txt", "fontes/OFL-InstrumentSerif.txt"]) {
    const t = readFileSync(join(RAIZ, "src/web/assets", f), "utf8");
    assert.match(t, /SIL OPEN FONT LICENSE Version 1\.1/i, f);
  }
  assert.match(readFileSync(join(RAIZ, "src/web/assets/icones/LICENSE-Phosphor-MIT.txt"), "utf8"), /MIT License[\s\S]*Phosphor Icons/);
});

test("fontes: woff2 valido, MIME font/woff2, cache publico, nosniff", async () => {
  for (const n of ["InstrumentSans-Variable", "InstrumentSerif-Regular"]) {
    const r = await pedir(`/assets/fontes/${n}.woff2`);
    assert.equal(r.status, 200, n);
    assert.equal(r.headers.get("content-type"), "font/woff2");
    assert.match(r.headers.get("cache-control") ?? "", /public, max-age=\d+/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    const b = new Uint8Array(await r.arrayBuffer());
    assert.equal(String.fromCharCode(...b.slice(0, 4)), "wOF2");
    assert.ok(b.length > 20_000, `${n}: ${b.length} bytes`);
    // identico ao arquivo de origem e ao do prototipo
    assert.deepEqual(Buffer.from(b), readFileSync(join(RAIZ, "src/web/assets/fontes", `${n}.woff2`)));
    assert.deepEqual(Buffer.from(b), readFileSync(join(RAIZ, "design/sistema/prototipo/fonts", `${n}.woff2`)));
  }
  assert.equal((await pedir("/assets/fontes/Outra.woff2")).status, 404);
});

test("sprite de icones: SVG com todos os simbolos usados e sem script", async () => {
  const r = await pedir("/assets/icones.svg");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") ?? "", /^image\/svg\+xml/);
  const t = await r.text();
  assert.ok(!/<script|on[a-z]+=|<foreignObject|href="http/i.test(t));
  for (const i of MENU) assert.ok(t.includes(`id="${i.icone}"`), `icone ${i.icone}`);
  for (const id of ["mais", "aviso", "ok", "info", "erro"]) assert.ok(t.includes(`id="${id}"`), id);
});

test("CSS usa as fontes locais, sem CDN, sem inline; fontes fora do CSS sao so as da familia local", () => {
  assert.ok(CSS_APP.includes('url("/assets/fontes/InstrumentSans-Variable.woff2")'));
  assert.ok(!/fonts\.googleapis|gstatic|cdn|unpkg/i.test(CSS_APP));
  assert.ok(/prefers-reduced-motion:reduce/.test(CSS_APP) && /color-scheme:dark/.test(CSS_APP) && /env\(safe-area-inset-bottom/.test(CSS_APP));
});

test("ambar so em acao principal, favorito e selecao: --acc nao aparece em texto de link, borda de cartao ou chip", () => {
  const usos = [...CSS_APP.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{[^}]*var\(--acc(?:-hi)?\)[^}]*\}/g)].map((x) => x[1].trim().replace(/\s+/g, " "));
  for (const sel of usos) assert.ok(/^(\.btn(:hover|:active)?|\.choice input|:root|\.gal-progresso|\.gal-item\.gal-escolhida|\.gal-fav\[aria-pressed="true"\])$/.test(sel), `uso inesperado do destaque em: ${sel}`);
  assert.ok(existsSync(join(RAIZ, "design/sistema/prototipo/fonts/InstrumentSans-Variable.woff2")));
});
