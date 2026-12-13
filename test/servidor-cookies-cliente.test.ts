// G11 (TSK-0063): a troca do link pela sessao grava DOIS cookies (sessao e aparelho). Pelo SERVIDOR HTTP REAL (127.0.0.1, porta 4342) cada um tem de sair
// como cabecalho Set-Cookie PROPRIO (o adaptador antigo juntava os cabecalhos e o navegador ficava so com o ultimo: a cliente caia no "link indisponivel").
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { iniciarServidor } from "../src/adaptadores/local/servidor.ts";
import { Autenticacao } from "../src/nucleo/autenticacao.ts";
import { trioDeFoto } from "./jpeg-sintetico.ts";

const PORTA = 4342;
const BASE = `http://127.0.0.1:${PORTA}`;
const chave = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => (i * 7 + 3) & 255)));

test("servidor real: POST /g/<token> devolve os cookies da sessao e do aparelho em cabecalhos Set-Cookie SEPARADOS, e a galeria abre com eles", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "servidor-cookies-"));
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  const auth = new Autenticacao(banco, { iteracoes: 1000 });
  const estudio = await auth.criarEstudio("Estudio Ficticio");
  await auth.criarUsuario(estudio, { email: "ana.teste@exemplo.test", nome: "Ana Teste", senha: "Senha-Ficticia-A-123" });
  const servidor = await iniciarServidor(PORTA, { banco, auth: { iteracoes: 1000 }, arquivosChave: chave, pastaObjetos: join(pasta, "objetos") });
  try {
    const login = await fetch(`${BASE}/entrar`, { method: "POST", redirect: "manual", headers: { origin: BASE, "content-type": "application/x-www-form-urlencoded" }, body: "email=ana.teste%40exemplo.test&senha=Senha-Ficticia-A-123" });
    assert.equal(login.status, 303);
    const cookie = /sessao=[A-Za-z0-9_-]+/.exec(login.headers.get("set-cookie") ?? "")![0];
    const f = (caminho: string, o: RequestInit = {}) => fetch(`${BASE}${caminho}`, { redirect: "manual", ...o, headers: { cookie, origin: BASE, ...(o.headers as Record<string, string> | undefined) } });
    const form = (caminho: string, campos: Record<string, string>) => f(caminho, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(campos).toString() });
    const c = await form("/clientes/novo", { nome: "Mariana Souza", whatsapp: "(11) 98888-1111", tipo: "gestante" });
    const clienteId = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers.get("location") ?? "")![1];
    const e = await form("/ensaios/novo", { cliente: clienteId, tipo: "gestante", data: "2027-03-10", hora: "10:00", duracao: "60", local: "estudio", confirmar: "1" });
    const ensaioId = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers.get("location") ?? "")![1];
    const g = await form("/galerias/nova", { ensaio: ensaioId, titulo: "G", texto_marca: "Mariana · #AAAAAA", intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1" });
    const galeriaId = /\/galerias\/([0-9a-f-]{36})/.exec(g.headers.get("location") ?? "")![1];
    const trio = trioDeFoto(5);
    const r = await f(`/galerias/${galeriaId}/fotos`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nome: "a.jpg", largura: trio.largura, altura: trio.altura, semente: 5, bytes: { alta: trio.alta.length, previa: trio.previa.length, miniatura: trio.miniatura.length } }) });
    assert.equal(r.status, 201);
    const fotoId = ((await r.json()) as { foto: { id: string } }).foto.id;
    for (const v of ["alta", "previa", "miniatura"] as const) assert.equal((await f(`/galerias/${galeriaId}/fotos/${fotoId}/${v}`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: trio[v] as BodyInit })).status, 200);
    assert.equal((await f(`/galerias/${galeriaId}/fotos/${fotoId}/concluir`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 200);
    assert.equal((await form(`/galerias/${galeriaId}/publicar`, { confirmar_nome: "Mariana Souza" })).status, 303);
    const pagina = await (await form(`/galerias/${galeriaId}/link`, {})).text();
    const caminho = new URL(/id="link-url"[^>]*value="([^"]+)"/.exec(pagina)![1]).pathname;
    const codigo = /id="link-codigo">(\d{6})</.exec(pagina)![1];

    const troca = await fetch(`${BASE}${caminho}`, { method: "POST", redirect: "manual", headers: { origin: BASE, "content-type": "application/x-www-form-urlencoded" }, body: `codigo=${codigo}` });
    assert.equal(troca.status, 303);
    const cookies = troca.headers.getSetCookie();
    assert.equal(cookies.length, 2, `dois Set-Cookie separados: ${JSON.stringify(cookies)}`);
    const sessao = cookies.find((x) => x.startsWith("galeria_sessao="))!;
    const aparelho = cookies.find((x) => x.startsWith("galeria_aparelho="))!;
    assert.ok(sessao && aparelho);
    assert.match(sessao, /; HttpOnly; SameSite=Lax; Path=\//);
    assert.match(aparelho, /^galeria_aparelho=[0-9a-f]{32}; HttpOnly; SameSite=Lax; Path=\//);
    const jar = cookies.map((x) => x.split(";")[0]).join("; ");
    const aberta = await fetch(`${BASE}/galeria`, { headers: { cookie: jar } });
    assert.equal(aberta.status, 200);
    const api = await fetch(`${BASE}/api/v1/cliente/galeria`, { headers: { cookie: jar } });
    assert.equal(api.status, 200);
  } finally {
    await new Promise<void>((r) => servidor.close(() => r()));
    servidor.closeAllConnections?.();
    await banco.fechar();
    rmSync(pasta, { recursive: true, force: true });
  }
});
