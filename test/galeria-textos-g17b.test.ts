// G17b (TSK-0076, achado G17-01 da QA): a ordem dos textos e publicar -> conferir em "Ver como a cliente" -> gerar o link.
// So texto e ordem: a regra de acesso nao muda (em rascunho /ver/fotos continua 409). Dados ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { montarApp } from "./ajuda-app.ts";
import { enviarFotoHttp, galeriaPronta } from "./ajuda-galeria.ts";
import { TEXTO_O_QUE_NAO_FAZ } from "../src/nucleo/galeria-acessos.ts";

const semHtml = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,;:])/g, "$1");

test("criterio 1: a ficha em rascunho manda publicar primeiro e conferir depois; nenhum texto manda conferir antes de publicar", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA, "Mariana Souza");
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1);
  const rascunho = semHtml(await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text());
  assert.ok(rascunho.includes("Para publicar, digite o nome da cliente: Mariana Souza."), rascunho);
  assert.ok(rascunho.includes("Depois de publicar, confira o que ela vai ver em Ver como a cliente e só então gere o link para a cliente."));
  assert.ok(!/antes de publicar, confira/i.test(rascunho) && !/confira em Ver como a cliente antes/i.test(rascunho));
  // publicada: a ficha manda conferir e so depois gerar o link
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/publicar`, { metodo: "POST", cookie: app.cookieA, campos: { confirmar_nome: "Mariana Souza" } })).status, 303);
  const publicada = semHtml(await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text());
  assert.ok(publicada.includes("Agora confira o que a cliente vai ver em Ver como a cliente e, só depois, use o bloco \"Link da cliente\" abaixo para gerar e enviar o acesso."), publicada);
});

test("criterio 1: o painel de protecao tambem diz 'depois de publicar e antes de gerar o link'", () => {
  const todos = TEXTO_O_QUE_NAO_FAZ;
  assert.ok(todos.includes("Ver como a cliente"), "o texto da conferencia existe");
  assert.ok(todos.includes("depois de publicar e antes de gerar o link"));
  assert.ok(!/antes de publicar/.test(todos));
});

test("criterio 2: 'Ver como a cliente' em rascunho explica o que fazer; a regra de acesso nao muda (409 e nenhuma foto)", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1);
  const r = await app.pedir(`/galerias/${g.galeriaId}/ver`, { cookie: app.cookieA });
  assert.equal(r.status, 200);
  const h = await r.text();
  const t = semHtml(h);
  assert.ok(t.includes("A galeria ainda não está publicada. Por isso não há fotos para mostrar aqui."), t);
  assert.ok(t.includes("Volte para a galeria e publique; depois abra \"Ver como a cliente\" de novo para conferir as prévias e só então gere o link para a cliente."));
  assert.ok(t.includes("Esta galeria não está publicada. A cliente não a vê. Publique a galeria e volte aqui para conferir."));
  assert.ok(!/src="\/arquivos\//.test(h), "nenhuma foto em rascunho");
  assert.equal((await app.pedirCru(`/galerias/${g.galeriaId}/ver/fotos`, { cookie: app.cookieA })).status, 409, "a regra de acesso continua: rascunho nao libera a previa");
});

test("criterio 3: o roteiro de aceite tem publicar -> ver como a cliente -> gerar link e os textos reais dos passos 12, 14 e 16", () => {
  const md = readFileSync(new URL("../relatorios/galeria.md", import.meta.url), "utf8");
  const linha = (n: number) => md.split(/\r?\n/).find((l) => l.startsWith(`| ${n} |`)) ?? "";
  const ordem = (trecho: string) => { for (let n = 1; n <= 30; n++) if (linha(n).includes(trecho)) return n; return -1; };
  const publicar = ordem("toque em **Publicar galeria**");
  const ver = ordem("toque em **Ver como a cliente**");
  const gerar = ordem("toque em **Gerar link para a cliente**");
  assert.ok(publicar > 0 && ver > publicar && gerar > ver, `ordem publicar(${publicar}) < ver(${ver}) < gerar(${gerar})`);
  assert.equal(ver, publicar + 1);
  assert.equal(gerar, ver + 1);
  const sem = (t: string) => t.replace(/\*\*/g, "");
  const p12 = sem(linha(12)), p14 = sem(linha(14)), p16 = sem(linha(16));
  assert.ok(/escolhas são da galeria/.test(p12) && /todos os aparelhos/.test(p12) && /mesmo link/.test(p12), p12);
  assert.ok(!/não aparecem/.test(p12) && !/cada uma com a sua própria sessão/.test(p12) && !/próprio conjunto de escolhas/.test(p12));
  assert.ok(p14.includes("Seleção enviada. As escolhas estão travadas."), p14);
  assert.ok(p16.includes("Este link não está mais ativo") && p16.includes("Link indisponível") && /tocar/.test(p16) && /recarreg/.test(p16), p16);
  assert.ok(!/antes de publicar/i.test(md), "nenhum texto do roteiro manda conferir antes de publicar");
});
