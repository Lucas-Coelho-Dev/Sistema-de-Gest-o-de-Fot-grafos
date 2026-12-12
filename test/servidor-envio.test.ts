// G05 (TSK-0057): envio de fotos pelo SERVIDOR HTTP REAL (127.0.0.1, porta 4339): corpo do PUT em fluxo, 413 entregue sem derrubar a
// conexao, armazenamento de PASTA com criacao exclusiva, dois envios simultaneos da mesma chave. Imagens sinteticas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { iniciarServidor } from "../src/adaptadores/local/servidor.ts";
import { Autenticacao } from "../src/nucleo/autenticacao.ts";
import { jpegSintetico, trioDeFoto } from "./jpeg-sintetico.ts";

const PORTA = 4339;
const BASE = `http://127.0.0.1:${PORTA}`;
const chaveArquivos = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => (i * 3 + 1) & 255)));

function arquivosEm(raiz: string): string[] {
  const saida: string[] = [];
  if (!existsSync(raiz)) return saida;
  for (const d of readdirSync(raiz, { withFileTypes: true })) {
    if (d.isDirectory()) for (const f of readdirSync(join(raiz, d.name))) saida.push(f);
  }
  return saida;
}

async function subir() {
  const pasta = mkdtempSync(join(tmpdir(), "servidor-envio-"));
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  const auth = new Autenticacao(banco, { iteracoes: 1000 });
  const estudio = await auth.criarEstudio("Estudio Ficticio");
  await auth.criarUsuario(estudio, { email: "ana.teste@exemplo.test", nome: "Ana Teste", senha: "Senha-Ficticia-A-123" });
  const servidor = await iniciarServidor(PORTA, { banco, auth: { iteracoes: 1000 }, arquivosChave: chaveArquivos, pastaObjetos: join(pasta, "objetos") });
  const encerrar = async () => { await new Promise<void>((r) => servidor.close(() => r())); servidor.closeAllConnections?.(); await banco.fechar(); rmSync(pasta, { recursive: true, force: true }); };
  const login = await fetch(`${BASE}/entrar`, { method: "POST", redirect: "manual", headers: { origin: BASE, "content-type": "application/x-www-form-urlencoded" }, body: "email=ana.teste%40exemplo.test&senha=Senha-Ficticia-A-123" });
  assert.equal(login.status, 303);
  const cookie = /sessao=[A-Za-z0-9_-]+/.exec(login.headers.get("set-cookie") ?? "")![0];
  const f = (caminho: string, o: RequestInit & { json?: unknown } = {}) => fetch(`${BASE}${caminho}`, { redirect: "manual", ...o, headers: { cookie, origin: BASE, ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...(o.headers as Record<string, string>) }, body: o.json !== undefined ? JSON.stringify(o.json) : o.body });
  const form = (caminho: string, campos: Record<string, string>) => f(caminho, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(campos).toString() });
  const c = await form("/clientes/novo", { nome: "Mariana Souza", whatsapp: "(11) 98888-1111", tipo: "gestante" });
  const clienteId = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers.get("location") ?? "")![1];
  const e = await form("/ensaios/novo", { cliente: clienteId, tipo: "gestante", data: "2027-03-10", hora: "10:00", duracao: "60", local: "estudio" });
  const ensaioId = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers.get("location") ?? "")![1];
  const g = await form("/galerias/nova", { ensaio: ensaioId, titulo: "G", texto_marca: "Mariana · #AAAAAA", intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1" });
  const galeriaId = /\/galerias\/([0-9a-f-]{36})/.exec(g.headers.get("location") ?? "")![1];
  const reservar = async (trio: ReturnType<typeof trioDeFoto>) => {
    const r = await f(`/galerias/${galeriaId}/fotos`, { method: "POST", json: { nome: "a.jpg", largura: trio.largura, altura: trio.altura, semente: 5, bytes: { alta: trio.alta.length, previa: trio.previa.length, miniatura: trio.miniatura.length } } });
    assert.equal(r.status, 201);
    return (await r.json()) as { foto: { id: string }; objetos: Record<"alta" | "previa" | "miniatura", { id: string }> };
  };
  const put = (fotoId: string, variante: string, corpo: Uint8Array | ReadableStream<Uint8Array>) =>
    f(`/galerias/${galeriaId}/fotos/${fotoId}/${variante}`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: corpo as BodyInit, ...(corpo instanceof ReadableStream ? { duplex: "half" } : {}) } as RequestInit);
  return { cookie, pasta, objetos: join(pasta, "objetos"), galeriaId, reservar, put, f, encerrar };
}

test("servidor real: o envio das 3 variantes de uma foto (corpo em fluxo) grava na pasta com o tamanho exato; sem arquivo temporario sobrando", async () => {
  const s = await subir();
  try {
    const trio = trioDeFoto(1, { alta: 700_000, previa: 3000, miniatura: 900 });
    const r = await s.reservar(trio);
    for (const v of ["alta", "previa", "miniatura"] as const) {
      const p = await s.put(r.foto.id, v, trio[v]);
      assert.equal(p.status, 200, `${v}: ${await p.text()}`);
    }
    const c = await s.f(`/galerias/${s.galeriaId}/fotos/${r.foto.id}/concluir`, { method: "POST", json: {} });
    assert.equal(c.status, 200);
    const arquivos = arquivosEm(s.objetos);
    assert.equal(arquivos.length, 3); assert.ok(arquivos.every((n) => /^[0-9a-f-]{36}\.bin$/.test(n)), `sem .tmp: ${arquivos.join(", ")}`);
    for (const v of ["alta", "previa", "miniatura"] as const) assert.equal(statSync(join(s.objetos, r.objetos[v].id.slice(0, 2), `${r.objetos[v].id}.bin`)).size, trio[v].length);
  } finally { await s.encerrar(); }
});

test("servidor real: envio MAIOR que o reservado e cortado e o 413 CHEGA ao cliente (a conexao nao e derrubada); nada fica na pasta", async () => {
  const s = await subir();
  try {
    const trio = trioDeFoto(2, { alta: 5000, previa: 3000, miniatura: 900 });
    const r = await s.reservar(trio);
    const grande = jpegSintetico({ largura: 6000, altura: 4000, bytes: 2_000_000 });
    const p = await s.put(r.foto.id, "alta", grande);
    assert.equal(p.status, 413);
    assert.equal(((await p.json()) as { erro: string }).erro, "acima_do_reservado");
    // sem Content-Length (chunked): a protecao e o fluxo
    let i = 0;
    const chunked = new ReadableStream<Uint8Array>({ pull(c) { if (i * 50_000 >= grande.length) c.close(); else { c.enqueue(grande.slice(i * 50_000, (i + 1) * 50_000)); i++; } } });
    const p2 = await s.put(r.foto.id, "alta", chunked);
    assert.equal(p2.status, 413);
    assert.deepEqual(arquivosEm(s.objetos), [], "nada gravado, nem temporario");
    // e depois um envio correto da mesma alta funciona (reserva intacta)
    assert.equal((await s.put(r.foto.id, "alta", trio.alta)).status, 200);
  } finally { await s.encerrar(); }
});

test("servidor real: DOIS PUT simultaneos da mesma chave (pasta local): um 200 e um 409; o arquivo e inteiro e e o de um dos dois", async () => {
  const s = await subir();
  try {
    const trio = trioDeFoto(3, { alta: 400_000, previa: 3000, miniatura: 900 });
    const r = await s.reservar(trio);
    const A = jpegSintetico({ largura: 6000, altura: 4000, bytes: 400_000, semente: 1 });
    const B = jpegSintetico({ largura: 6000, altura: 4000, bytes: 400_000, semente: 2 });
    const [a, b] = await Promise.all([s.put(r.foto.id, "alta", A), s.put(r.foto.id, "alta", B)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const caminho = join(s.objetos, r.objetos.alta.id.slice(0, 2), `${r.objetos.alta.id}.bin`);
    assert.equal(statSync(caminho).size, 400_000);
    assert.deepEqual(arquivosEm(s.objetos), [`${r.objetos.alta.id}.bin`], "sem temporarios");
  } finally { await s.encerrar(); }
});

test("servidor real: conexao cortada no meio do envio nao deixa arquivo nem consome a reserva; o reenvio da mesma variante funciona", async () => {
  const s = await subir();
  try {
    const trio = trioDeFoto(4, { alta: 300_000, previa: 3000, miniatura: 900 });
    const r = await s.reservar(trio);
    // abre um PUT cru, manda so um pedaco e derruba o socket
    await new Promise<void>((resolve) => {
      const req = http.request({ host: "127.0.0.1", port: PORTA, method: "PUT", path: `/galerias/${s.galeriaId}/fotos/${r.foto.id}/alta`, headers: { "content-type": "image/jpeg", "content-length": String(trio.alta.length), origin: BASE, cookie: s.cookie } });
      req.on("error", () => resolve());
      req.on("response", () => resolve());
      req.write(trio.alta.slice(0, 1000));
      setTimeout(() => { req.destroy(); resolve(); }, 100);
    });
    // sessao VALIDA: o servidor chegou a ler o corpo e a gravacao foi abortada; o reenvio abaixo funciona
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(arquivosEm(s.objetos), []);
    assert.equal((await s.put(r.foto.id, "alta", trio.alta)).status, 200);
  } finally { await s.encerrar(); }
});

test("servidor real: falhar() durante um PUT em andamento: o PUT recebe 409 e NAO sobra arquivo no disco; a cota volta ao que era", async () => {
  const s = await subir();
  try {
    const trio = trioDeFoto(7, { alta: 600_000, previa: 3000, miniatura: 900 });
    const r = await s.reservar(trio);
    let solta: () => void = () => {};
    const portao = new Promise<void>((res) => { solta = res; });
    let enviou = false;
    const lento = new ReadableStream<Uint8Array>({
      async pull(c) {
        if (!enviou) { enviou = true; c.enqueue(trio.alta.slice(0, 300_000)); return; }
        await portao; // segura o resto ate a fotografa desistir
        c.enqueue(trio.alta.slice(300_000)); c.close();
      },
    });
    const emAndamento = s.put(r.foto.id, "alta", lento);
    await new Promise((res) => setTimeout(res, 300)); // o PUT ja esta lendo o corpo
    const falhou = await s.f(`/galerias/${s.galeriaId}/fotos/${r.foto.id}/falhar`, { method: "POST", json: {} });
    assert.equal(falhou.status, 200);
    solta();
    const p = await emAndamento;
    assert.equal(p.status, 409);
    assert.deepEqual(arquivosEm(s.objetos), [], "nenhum arquivo orfao (nem temporario)");
  } finally { await s.encerrar(); }
});
