// G17-08 (TSK-0078): a limpeza de GPS pelo SERVIDOR HTTP REAL (127.0.0.1, porta 4341) com armazenamento de PASTA: a alta gravada com GPS sai
// limpa por /arquivos (link da fotografa, mesma rota e mesma limpeza da cliente); alta malformada devolve erro SEM derrubar o servidor e sem GPS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { iniciarServidor } from "../src/adaptadores/local/servidor.ts";
import { Autenticacao, resumoToken } from "../src/nucleo/autenticacao.ts";
import { ChavesLinks, assinarLink, decodificarChave } from "../src/nucleo/links-assinados.ts";
import { trioDeFoto } from "./jpeg-sintetico.ts";
import { RASTROS_GPS, app1Exif, bytesDe, contem, jpegComGps, juntar, segmentos, tagsIfd0, tiff } from "./jpeg-gps.ts";

const PORTA = 4341;
const BASE = `http://127.0.0.1:${PORTA}`;
const chaveArquivos = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => (i * 3 + 7) & 255)));

async function subir() {
  const pasta = mkdtempSync(join(tmpdir(), "limpeza-gps-"));
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  const auth = new Autenticacao(banco, { iteracoes: 1000 });
  const estudioId = await auth.criarEstudio("Estudio Ficticio");
  await auth.criarUsuario(estudioId, { email: "ana.teste@exemplo.test", nome: "Ana Teste", senha: "Senha-Ficticia-A-123" });
  const servidor = await iniciarServidor(PORTA, { banco, auth: { iteracoes: 1000 }, arquivosChave: chaveArquivos, pastaObjetos: join(pasta, "objetos") });
  const encerrar = async () => { await new Promise<void>((r) => servidor.close(() => r())); servidor.closeAllConnections?.(); await banco.fechar(); rmSync(pasta, { recursive: true, force: true }); };
  const login = await fetch(`${BASE}/entrar`, { method: "POST", redirect: "manual", headers: { origin: BASE, "content-type": "application/x-www-form-urlencoded" }, body: "email=ana.teste%40exemplo.test&senha=Senha-Ficticia-A-123" });
  assert.equal(login.status, 303);
  const cookie = /sessao=([A-Za-z0-9_-]+)/.exec(login.headers.get("set-cookie") ?? "")![0];
  const f = (caminho: string, o: RequestInit & { json?: unknown } = {}) => fetch(`${BASE}${caminho}`, { redirect: "manual", ...o, headers: { cookie, origin: BASE, ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...(o.headers as Record<string, string>) }, body: o.json !== undefined ? JSON.stringify(o.json) : o.body });
  const form = (caminho: string, campos: Record<string, string>) => f(caminho, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(campos).toString() });
  const c = await form("/clientes/novo", { nome: "Mariana Souza", whatsapp: "(11) 98888-1111", tipo: "gestante" });
  const clienteId = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers.get("location") ?? "")![1];
  const e = await form("/ensaios/novo", { cliente: clienteId, tipo: "gestante", data: "2027-03-10", hora: "10:00", duracao: "60", local: "estudio" });
  const ensaioId = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers.get("location") ?? "")![1];
  const g = await form("/galerias/nova", { ensaio: ensaioId, titulo: "G", texto_marca: "Mariana · #AAAAAA", intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1" });
  const galeriaId = /\/galerias\/([0-9a-f-]{36})/.exec(g.headers.get("location") ?? "")![1];
  const chaves = await ChavesLinks.derivar(decodificarChave(chaveArquivos));
  /** Envia uma foto com a ALTA dada (como era antes da mudanca: sem nenhuma limpeza no envio) e devolve o link /arquivos da alta para a fotografa. */
  const enviar = async (alta: Uint8Array) => {
    const trio = { ...trioDeFoto(5, { alta: 3000, previa: 2000, miniatura: 900 }), alta };
    const r = await f(`/galerias/${galeriaId}/fotos`, { method: "POST", json: { nome: "a.jpg", largura: trio.largura, altura: trio.altura, semente: 5, bytes: { alta: alta.length, previa: trio.previa.length, miniatura: trio.miniatura.length } } });
    assert.equal(r.status, 201);
    const j = (await r.json()) as { foto: { id: string }; objetos: Record<"alta" | "previa" | "miniatura", { id: string }> };
    for (const v of ["alta", "previa", "miniatura"] as const) {
      const p = await f(`/galerias/${galeriaId}/fotos/${j.foto.id}/${v}`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: trio[v] as BodyInit });
      assert.equal(p.status, 200, `PUT ${v}`);
    }
    const t = await assinarLink(chaves, { estudioId, galeriaId, objetoId: j.objetos.alta.id, variante: "alta", tipo: "fotografa", sessaoId: await resumoToken(cookie.split("=")[1]), validadeSeg: 120 }, new Date());
    const arquivoNoDisco = join(pasta, "objetos", j.objetos.alta.id.slice(0, 2), `${j.objetos.alta.id}.bin`);
    return { caminho: `/arquivos/${t}`, arquivoNoDisco };
  };
  return { cookie, f, enviar, encerrar };
}

test("servidor real: alta gravada COM GPS no disco sai limpa por /arquivos (bytes comprimidos identicos); o arquivo no disco nao muda", async () => {
  const s = await subir();
  try {
    const j = jpegComGps({ tiff: { miniatura: true, orientacao: 3 }, bytesScan: 250_000 });
    const { caminho, arquivoNoDisco } = await s.enviar(j.bytes);
    assert.ok(contem(readFileSync(arquivoNoDisco), RASTROS_GPS(false)[0]), "no disco continua o original (decisao: limpar ao servir)");
    const r = await s.f(caminho);
    assert.equal(r.status, 200);
    const fora = new Uint8Array(await r.arrayBuffer());
    for (const le of [false, true]) for (const x of RASTROS_GPS(le)) assert.ok(!contem(fora, x));
    for (const t of ["GPSLatitude", "Cidade Ficticia", "Rua Ficticia"]) assert.ok(!contem(fora, t), t);
    assert.deepEqual(fora.subarray(segmentos(fora).inicioDados), j.bytes.subarray(segmentos(j.bytes).inicioDados));
    assert.equal(tagsIfd0(fora).get(0x0112), 3);
    assert.deepEqual(readFileSync(arquivoNoDisco), Buffer.from(j.bytes), "o hash/integridade guardado no banco continua valendo para o arquivo gravado");
  } finally { await s.encerrar(); }
});

test("servidor real: alta malformada (Exif cortado por dentro, corpo que quebra no meio, segmento gigante) nunca derruba o servidor nem sai com GPS", async () => {
  const s = await subir();
  try {
    const j = jpegComGps({ bytesScan: 4000 });
    const casos: Uint8Array[] = [
      juntar(j.bytes.subarray(0, 2), app1Exif(tiff().slice(0, 150)), j.bytes.subarray(2)), // Exif cortado: segmento descartado, foto sai limpa (200)
      juntar(j.bytes.subarray(0, 40), [0xff, 0xe1, 0xff, 0xff], bytesDe("Exif\0\0MM\0*"), tiff(), [0xff, 0xd9]), // segmento gigante que come o resto do arquivo (404/400)
      juntar(j.bytes.subarray(0, j.bytes.length - 2), [0xff, 0xff, 0xff, 0xd9]), // marcadores de preenchimento no fim
      juntar([0xff, 0xd8, 0xff], new Uint8Array(500).fill(0xff), [0xd9]), // so preenchimento
      juntar(j.bytes.subarray(0, j.bytes.length - 2), [0xff, 0xc0, 0xff, 0xff], [0xff, 0xd9]), // quebra DEPOIS do cabecalho (segmento de 65535 bytes que nao existe)
    ];
    const esperado = [200, 404, 200, 404, 404]; // o 4o (so preenchimento, sem scan) tambem e recusado
    for (const [k, c] of casos.entries()) {
      const { caminho } = await s.enviar(c);
      const r = await s.f(caminho);
      assert.equal(r.status, esperado[k], `caso ${k}: status ${r.status} (falha depois do cabecalho tambem e 404, nunca 400)`);
      const corpo = new Uint8Array(await r.arrayBuffer());
      for (const le of [false, true]) for (const x of RASTROS_GPS(le)) assert.ok(!contem(corpo, x), `caso ${k}: GPS`);
      for (const t of ["GPSLatitude", "Cidade Ficticia"]) assert.ok(!contem(corpo, t), `caso ${k}: ${t}`);
      assert.equal((await fetch(`${BASE}/saude`)).status, 200, `caso ${k}: servidor de pe`);
    }
  } finally { await s.encerrar(); }
});
