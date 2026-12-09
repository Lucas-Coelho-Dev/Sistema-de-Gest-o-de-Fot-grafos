// G03 (TSK-0055): regras, estados e telas do painel da galeria. Dados ficticios; tudo pelas rotas reais (HTTP em memoria) e pelo banco.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { CAMPOS_PADRAO, criarGaleriaHttp, enviarFotoHttp, galeriaPronta, semearEnsaio } from "./ajuda-galeria.ts";
import { codigoEnsaio, textoMarcaPadrao, validarGaleria, validarTextoMarca } from "../src/nucleo/galerias.ts";

const UUID = "0a1b2c3d-1111-4222-8333-444455556666";

test("texto da marca: recusa CPF (com e sem pontuacao), numero longo, vazio e excesso de tamanho; aceita nome + codigo", () => {
  for (const ruim of ["Maria 123.456.789-09", "123.456.789-09", "12345678909", "Maria 12345678909 Silva", "123 456 789 09", "Telefone 11 99999 8888", "", "   ", "a".repeat(81), "Maria\u0007Silva"]) {
    assert.equal(validarTextoMarca(ruim).ok, false, `deveria recusar: ${JSON.stringify(ruim)}`);
  }
  const msg = validarTextoMarca("Maria 123.456.789-09");
  assert.ok(!msg.ok && /CPF/.test(msg.erro), "a mensagem explica o motivo");
  for (const bom of ["Mariana Souza · #A1B2C3", "Família Prado", "a".repeat(80), "Natal 2026 - Prado", "Ensaio 12 de 2027"]) assert.equal(validarTextoMarca(bom).ok, true, bom);
});

test("texto padrao da marca = nome da cliente + codigo do ensaio (cabe em 80 caracteres e nunca e recusado)", () => {
  const t = textoMarcaPadrao("Mariana Souza", UUID);
  assert.equal(t, `Mariana Souza · #${codigoEnsaio(UUID)}`);
  assert.equal(codigoEnsaio(UUID), "0A1B2C");
  const longo = textoMarcaPadrao("Maria ".repeat(40), UUID);
  assert.ok(longo.length <= 80 && longo.endsWith("#0A1B2C"), longo);
  assert.equal(validarTextoMarca(longo).ok, true);
});

test("validacao da galeria: padroes 60 previas / 40 finais; limites configuraveis; valores fora da faixa e texto invalido sao recusados com mensagem por campo", () => {
  const v = validarGaleria({ titulo: "Gestante", texto_marca: "Ana · #ABC123" });
  assert.ok(v.ok);
  if (v.ok) assert.deepEqual([v.valor.limite_previas, v.valor.limite_finais, v.valor.intensidade_marca, v.valor.previas_dias, v.valor.exige_codigo], [60, 40, 40, 90, false]);
  const cfg = validarGaleria({ titulo: "G", texto_marca: "M", limite_previas: "25", limite_finais: "12", intensidade: "70", previas_dias: "30", exige_codigo: "1" });
  assert.ok(cfg.ok);
  if (cfg.ok) assert.deepEqual([cfg.valor.limite_previas, cfg.valor.limite_finais, cfg.valor.intensidade_marca, cfg.valor.previas_dias, cfg.valor.exige_codigo], [25, 12, 70, 30, true]);
  const ruim = validarGaleria({ titulo: "", texto_marca: "CPF 123.456.789-09", limite_previas: "0", limite_finais: "abc", intensidade: "101", previas_dias: "400" });
  assert.ok(!ruim.ok);
  if (!ruim.ok) assert.deepEqual(Object.keys(ruim.erros).sort(), ["intensidade", "limite_finais", "limite_previas", "previas_dias", "texto_marca", "titulo"]);
});

test("criterios 1 e 2: a galeria nasce em 'rascunho'; UMA galeria nao encerrada por ensaio (a segunda e recusada com mensagem clara); encerrada libera outra", async () => {
  const app = await montarApp();
  const e = await semearEnsaio(app, app.cookieA);
  const g1 = await criarGaleriaHttp(app, app.cookieA, e.ensaioId);
  assert.equal(g1.resposta.status, 303);
  assert.match(g1.resposta.headers.get("location") ?? "", /^\/galerias\/[0-9a-f-]{36}\?salvo=1$/);
  const [linha] = await app.priv<{ estado: string; estudio_id: string; cliente_id: string }>("select estado, estudio_id, cliente_id from galeria where id = $1", [g1.id]);
  assert.equal(linha.estado, "rascunho");
  assert.equal(linha.estudio_id, app.estudioA);
  assert.equal(linha.cliente_id, e.clienteId, "a cliente vem do ensaio, nao do formulario");

  const g2 = await criarGaleriaHttp(app, app.cookieA, e.ensaioId, { titulo: "Outra tentativa" });
  assert.equal(g2.resposta.status, 409, "segunda galeria do mesmo ensaio");
  const t = await g2.resposta.text();
  assert.match(t, /Este ensaio já tem uma galeria em andamento/);
  assert.ok(t.includes(`/galerias/${g1.id}`), "a mensagem leva para a galeria existente");
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from galeria where ensaio_id = $1", [e.ensaioId]))[0].n, 1);
  // o formulario (GET) tambem avisa
  const form = await app.pedir(`/galerias/nova?ensaio=${e.ensaioId}`, { cookie: app.cookieA });
  assert.equal(form.status, 409); assert.match(await form.text(), /já tem uma galeria em andamento/);
  // o indice unico e a ultima palavra: duas criacoes SIMULTANEAS terminam com uma so
  const e2 = await semearEnsaio(app, app.cookieA, "Beatriz Lima", "2027-03-12");
  const rs = await Promise.all([criarGaleriaHttp(app, app.cookieA, e2.ensaioId), criarGaleriaHttp(app, app.cookieA, e2.ensaioId, { titulo: "Simultanea" })]);
  assert.deepEqual(rs.map((r) => r.resposta.status).sort(), [303, 409]);
  // encerrada deixa de contar: o ensaio pode ter outra galeria
  await app.priv("update galeria set estado = 'encerrada' where id = $1", [g1.id]);
  const g3 = await criarGaleriaHttp(app, app.cookieA, e.ensaioId, { titulo: "Depois de encerrar" });
  assert.equal(g3.resposta.status, 303);
});

test("criterio 3: texto da marca recusa CPF e excesso de tamanho nas telas; o padrao e o nome da cliente + codigo do ensaio", async () => {
  const app = await montarApp();
  const e = await semearEnsaio(app, app.cookieA, "Mariana Souza");
  const form = await (await app.pedir(`/galerias/nova?ensaio=${e.ensaioId}`, { cookie: app.cookieA })).text();
  assert.ok(form.includes(`value="Mariana Souza · #${codigoEnsaio(e.ensaioId)}"`), "texto padrao no formulario");
  const antes = (await app.priv<{ n: number }>("select count(*)::int as n from galeria"))[0].n;
  const cpf = await criarGaleriaHttp(app, app.cookieA, e.ensaioId, { texto_marca: "Mariana 123.456.789-09" });
  assert.equal(cpf.resposta.status, 400);
  const tcpf = await cpf.resposta.text();
  assert.match(tcpf, /não use CPF/); assert.ok(tcpf.includes('href="#texto_marca"'), "o resumo de erros leva ao campo");
  const longo = await criarGaleriaHttp(app, app.cookieA, e.ensaioId, { texto_marca: "x".repeat(81) });
  assert.equal(longo.resposta.status, 400); assert.match(await longo.resposta.text(), /no máximo 80 caracteres/);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from galeria"))[0].n, antes, "nada foi gravado");
  // o banco tambem recusa (defesa em profundidade)
  await assert.rejects(app.banco.comEstudio(app.estudioA, (tx) => tx.executar("update galeria set texto_marca = 'CPF 123.456.789-09' where false")).then(() =>
    app.priv("insert into galeria(id, estudio_id, ensaio_id, cliente_id, titulo, texto_marca) values ('g-cpf', $1, $2, $3, 'x', '123.456.789-09')", [app.estudioA, e.ensaioId, e.clienteId])), /check|violates/i);
});

test("criterio 4: limites 60 previas / 40 finais por padrao e CONFIGURAVEIS (na criacao e na edicao); limite nao pode ficar abaixo do que ja foi enviado", async () => {
  const app = await montarApp();
  const e = await semearEnsaio(app, app.cookieA);
  const g = await criarGaleriaHttp(app, app.cookieA, e.ensaioId, { limite_previas: "", limite_finais: "" });
  const [l0] = await app.priv<{ limite_previas: number; limite_finais: number }>("select limite_previas, limite_finais from galeria where id = $1", [g.id]);
  assert.deepEqual(l0, { limite_previas: 60, limite_finais: 40 });
  const ed = await app.pedir(`/galerias/${g.id}/editar`, { metodo: "POST", cookie: app.cookieA, campos: { ...CAMPOS_PADRAO, limite_previas: "2", limite_finais: "7" } });
  assert.equal(ed.status, 303);
  const [l1] = await app.priv<{ limite_previas: number; limite_finais: number }>("select limite_previas, limite_finais from galeria where id = $1", [g.id]);
  assert.deepEqual(l1, { limite_previas: 2, limite_finais: 7 });
  await enviarFotoHttp(app, app.cookieA, g.id, 1); await enviarFotoHttp(app, app.cookieA, g.id, 2);
  const abaixo = await app.pedir(`/galerias/${g.id}/editar`, { metodo: "POST", cookie: app.cookieA, campos: { ...CAMPOS_PADRAO, limite_previas: "1" } });
  assert.equal(abaixo.status, 400); assert.match(await abaixo.text(), /já existem 2 fotos/);
});

test("criterio 5: auditoria de criacao e de edicao (quem, quando, o que); a auditoria nao guarda o texto da marca nem dados da cliente", async () => {
  const app = await montarApp();
  const e = await semearEnsaio(app, app.cookieA, "Mariana Souza");
  const g = await criarGaleriaHttp(app, app.cookieA, e.ensaioId, { texto_marca: "SEGREDO-DA-MARCA Mariana" });
  await app.pedir(`/galerias/${g.id}/editar`, { metodo: "POST", cookie: app.cookieA, campos: { ...CAMPOS_PADRAO, titulo: "Titulo novo", intensidade: "55", texto_marca: "Mariana · #XYZ789" } });
  const ev = await app.priv<{ acao: string; usuario_id: string; entidade: string; entidade_id: string; detalhes: { campos: string[] } }>(
    "select acao, usuario_id, entidade, entidade_id, detalhes from auditoria where entidade = 'galeria' order by id");
  assert.deepEqual(ev.map((x) => x.acao), ["galeria_criada", "galeria_editada"]);
  for (const x of ev) { assert.equal(x.usuario_id, app.usuarioA); assert.equal(x.entidade_id, g.id); }
  assert.deepEqual([...ev[1].detalhes.campos].sort(), ["intensidade_marca", "texto_marca", "titulo"]);
  assert.ok(!JSON.stringify(ev).includes("SEGREDO"), "o texto da marca nao vai para a auditoria");
  const tela = await (await app.pedir("/auditoria", { cookie: app.cookieA })).text();
  assert.match(tela, /Galeria criada/); assert.match(tela, /Galeria editada/); assert.match(tela, /campos: nome da galeria, texto da marca, intensidade da marca/);
  assert.ok(tela.includes(`/galerias/${g.id}`)); assert.ok(!tela.includes("SEGREDO"));
});

test("telas: lista, nova (escolher ensaio), ficha e edicao; menu com Galerias; textos do usuario escapados (XSS em titulo e texto da marca)", async () => {
  const app = await montarApp();
  const e = await semearEnsaio(app, app.cookieA);
  const escolher = await (await app.pedir("/galerias/nova", { cookie: app.cookieA })).text();
  assert.ok(escolher.includes(`value="${e.ensaioId}"`), "o ensaio sem galeria aparece para escolher");
  const xss = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const g = await criarGaleriaHttp(app, app.cookieA, e.ensaioId, { titulo: xss, texto_marca: xss.slice(0, 70) });
  assert.equal(g.resposta.status, 303);
  const lista = await (await app.pedir("/galerias", { cookie: app.cookieA })).text();
  const ficha = await (await app.pedir(`/galerias/${g.id}`, { cookie: app.cookieA })).text();
  const edit = await (await app.pedir(`/galerias/${g.id}/editar`, { cookie: app.cookieA })).text();
  const ver = await (await app.pedir(`/galerias/${g.id}/ver`, { cookie: app.cookieA })).text();
  for (const [nome, t] of Object.entries({ lista, ficha, edit, ver })) {
    assert.ok(!t.includes("<script>alert"), `${nome}: script do usuario nao pode aparecer cru`);
    assert.ok(!/<img src=x/.test(t), `${nome}: tag do usuario nao pode aparecer crua`);
    assert.ok(t.includes("&lt;script&gt;"), `${nome}: o texto aparece escapado`);
  }
  assert.match(lista, /<a href="\/galerias" aria-current="page"/, "menu: Galerias e um link e fica como pagina atual");
  assert.match(ficha, /Rascunho/); assert.match(ficha, /Mariana/);
  // sem scripts inline nem manipuladores de evento nas telas novas
  for (const t of [lista, ficha, edit, ver, escolher]) {
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(t), "script inline");
    const semValores = t.replace(/="[^"]*"/g, '=""'); // o texto do usuario aparece escapado DENTRO de atributos (value, alt, data-marca)
    assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(semValores), "manipulador de evento inline");
    assert.ok(!/<[a-z][^>]*\sstyle\s*=/i.test(semValores), "estilo inline");
  }
});

test("seguranca das rotas novas: sem sessao vai para o login; POST com origem errada e recusado; metodos nao previstos; id invalido e 404", async () => {
  const app = await montarApp();
  const e = await semearEnsaio(app, app.cookieA);
  const g = await criarGaleriaHttp(app, app.cookieA, e.ensaioId);
  for (const rota of ["/galerias", "/galerias/nova", `/galerias/${g.id}`, `/galerias/${g.id}/editar`, `/galerias/${g.id}/ver`]) {
    const r = await app.pedir(rota);
    assert.equal(r.status, 303, rota); assert.match(r.headers.get("location") ?? "", /entrar/);
  }
  for (const rota of [`/galerias/${g.id}/editar`, `/galerias/${g.id}/publicar`, `/galerias/${g.id}/despublicar`, "/galerias/nova"]) {
    const r = await app.pedir(rota, { metodo: "POST", cookie: app.cookieA, campos: { ...CAMPOS_PADRAO, ensaio: e.ensaioId }, origin: "http://evil.example" });
    assert.equal(r.status, 403, `${rota}: origem estranha`);
  }
  assert.equal((await app.pedir(`/galerias/${g.id}/publicar`, { cookie: app.cookieA })).status, 405);
  assert.equal((await app.pedir(`/galerias/${g.id}`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 405);
  assert.equal((await app.pedir("/galerias/00000000-0000-4000-8000-000000000000", { cookie: app.cookieA })).status, 404);
  assert.equal((await app.pedir("/galerias/nao-e-id", { cookie: app.cookieA })).status, 404);
  // a ficha do ensaio mostra o codigo e leva a galeria
  const fe = await (await app.pedir(`/ensaios/${e.ensaioId}`, { cookie: app.cookieA })).text();
  assert.ok(fe.includes(`#${codigoEnsaio(e.ensaioId)}`) && fe.includes(`/galerias/${g.id}`), "ficha do ensaio: codigo e link da galeria");
  const fe2 = await semearEnsaio(app, app.cookieA, "Sem Galeria", "2027-04-01");
  assert.ok((await (await app.pedir(`/ensaios/${fe2.ensaioId}`, { cookie: app.cookieA })).text()).includes(`/galerias/nova?ensaio=${fe2.ensaioId}`), "ensaio sem galeria: botao Criar galeria");
});

test("galeriaPronta (ajuda): cria a galeria e uma foto pelas rotas reais", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const f = await enviarFotoHttp(app, app.cookieA, g.galeriaId, 5);
  assert.match(f.fotoId, /^[0-9a-f-]{36}$/);
});
