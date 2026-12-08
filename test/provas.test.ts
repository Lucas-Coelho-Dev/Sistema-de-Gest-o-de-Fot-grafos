import { test, after } from "node:test";
import assert from "node:assert/strict";
import { request, type Server } from "node:http";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { iniciarServidor } from "../src/adaptadores/local/servidor.ts";
import { CHAVE_TESTE } from "./chave-teste.ts";
import { criarManipulador } from "../src/nucleo/manipulador.ts";
import { rotaProvas } from "../src/web/provas.ts";

const PORTA_OFF = 43211;
const PORTA_ON = 43212;
const servidores: Server[] = [];
after(() => Promise.all(servidores.map((s) => new Promise<void>((r) => s.close(() => r())))));

/** Pedido cru: o caminho vai exatamente como escrito (sem normalizar). */
function pedir(porta: number, caminho: string, metodo = "GET"): Promise<{ status: number; corpo: Buffer; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: porta, path: caminho, method: metodo, timeout: 5000, agent: false }, (res) => {
      const partes: Buffer[] = [];
      res.on("data", (d) => partes.push(d));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, corpo: Buffer.concat(partes), headers: res.headers }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

test("rotas de prova desligadas por padrao (sem PROVAS)", async () => {
  servidores.push(await iniciarServidor(PORTA_OFF, { arquivosChave: CHAVE_TESTE }));
  for (const c of ["/provas/p0b", "/provas/p0b/imagens/001.jpg", "/provas/p0b/p0b-proc.js"]) {
    assert.equal((await pedir(PORTA_OFF, c)).status, 404, c);
  }
});

test("manipulador sem config.provas devolve 404", async () => {
  const h = criarManipulador({ porta: 4999 });
  const r = await h(new Request("http://127.0.0.1:4999/provas/p0b", { headers: { host: "127.0.0.1:4999" } }));
  assert.equal(r.status, 404);
});

test("com PROVAS: pagina, scripts e CSP sem inline", async () => {
  servidores.push(await iniciarServidor(PORTA_ON, { provas: true, arquivosChave: CHAVE_TESTE }));
  const p = await pedir(PORTA_ON, "/provas/p0b");
  assert.equal(p.status, 200);
  const html = p.corpo.toString("utf8");
  assert.match(String(p.headers["content-security-policy"]), /script-src 'self'/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, "script inline");
  assert.doesNotMatch(html, /\son[a-z]+=|style=/i, "handler/estilo inline");
  for (const s of ["p0b-proc.js", "p0b-pagina.js", "p0b-worker.js"]) {
    const r = await pedir(PORTA_ON, `/provas/p0b/${s}`);
    assert.equal(r.status, 200, s);
    assert.match(String(r.headers["content-type"]), /javascript/);
  }
});

test("com PROVAS: imagem valida (se gerada) e metodo diferente de GET recusado", async (t) => {
  const arq = join(import.meta.dirname, "..", ".dados", "imagens-sinteticas", "sintetica-001.jpg");
  if (existsSync(arq)) {
    const r = await pedir(PORTA_ON, "/provas/p0b/imagens/001.jpg", "HEAD");
    assert.equal(r.status, 200);
    assert.equal(r.headers["content-type"], "image/jpeg");
  } else t.diagnostic("imagens sinteticas ausentes: parte pulada");
  assert.equal((await pedir(PORTA_ON, "/provas/p0b", "POST")).status, 405);
  assert.equal((await pedir(PORTA_ON, "/provas/p0b/imagens/999.jpg")).status, 404);
});

test("com PROVAS: nome invalido recusado", async () => {
  for (const c of ["/provas/p0b/imagens/1.jpg", "/provas/p0b/imagens/0001.jpg", "/provas/p0b/imagens/abc.jpg", "/provas/p0b/imagens/001.png", "/provas/p0b/imagens/001.jpg.bak", "/provas/p0b/outro.js", "/provas/p0b/imagens/"]) {
    assert.equal((await pedir(PORTA_ON, c)).status, 404, c);
  }
});

test("com PROVAS: travessia de caminho recusada", async () => {
  const alvos = [
    "/provas/p0b/imagens/..%2f..%2f..%2fpackage.json",
    "/provas/p0b/imagens/..%5c..%5cpackage.json",
    "/provas/p0b/imagens/%2e%2e/%2e%2e/package.json",
    "/provas/p0b/imagens/001.jpg%00.txt",
    "/provas/p0b/..%2fsrc%2fnucleo%2fconfig.ts",
    "/provas/p0b/imagens/../../package.json",
    "/provas/p0b/imagens/001/../../../package.json",
  ];
  for (const c of alvos) {
    const r = await pedir(PORTA_ON, c);
    assert.notEqual(r.status, 200, c);
    assert.doesNotMatch(r.corpo.toString("utf8"), /app-fotografos|criarManipulador/, c);
  }
});

test("rotaProvas direto: o leitor so recebe nomes validados", async () => {
  const pedidos: string[] = [];
  const leitor = { ler: async (r: string) => { pedidos.push(r); return new Uint8Array([1]); } };
  for (const c of ["/provas/p0b/imagens/..%2fx.jpg", "/provas/p0b/imagens/12.jpg", "/provas/p0b/..%2fx.js", "/provas/p0b/imagens/a/b.jpg"]) {
    const r = await rotaProvas(c, "GET", leitor);
    assert.equal(r?.status, 404, c);
  }
  assert.deepEqual(pedidos, []);
  assert.equal((await rotaProvas("/provas/p0b/imagens/007.jpg", "GET", leitor))?.status, 200);
  assert.deepEqual(pedidos, ["imagens/007"]);
  assert.equal(await rotaProvas("/saude", "GET", leitor), null);
});

test("rotas de prova continuam recusando Host estranho", async () => {
  const h = criarManipulador({ porta: 4999, provas: { ler: async () => new Uint8Array([1]) } });
  const r = await h(new Request("http://evil.example.com/provas/p0b", { headers: { host: "evil.example.com" } }));
  assert.equal(r.status, 421);
});
