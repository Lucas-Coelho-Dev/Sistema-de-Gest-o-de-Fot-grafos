// US-E1-06 (TSK-0024): busca com 500 clientes ficticios (tempo medido), filtros, ficha com ensaios, arquivar com confirmacao. Isolamento A x B.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { listarClientes } from "../src/nucleo/clientes.ts";

const idDe = (r: Response) => /^\/clientes\/([0-9a-f-]{36})\?salvo=1$/.exec(r.headers.get("location") ?? "")?.[1] ?? "";

async function criar(app: Awaited<ReturnType<typeof montarApp>>, cookie: string, campos: Record<string, string>): Promise<string> {
  const r = await app.pedir("/clientes/novo", { metodo: "POST", cookie, campos });
  assert.equal(r.status, 303);
  return idDe(r);
}

test("criterio 1: busca por nome ou parte do WhatsApp em ate 1 s com 500 clientes ficticios (tempo medido)", async () => {
  const app = await montarApp();
  await app.priv(
    `insert into cliente(estudio_id, nome, whatsapp, tipo_ensaio, ficticio)
     select $1, 'Ana Exemplo ' || lpad(i::text, 3, '0'), '5511' || lpad((900000000 + i)::text, 9, '0'), case when i % 2 = 0 then 'gestante' else 'familia' end, true
     from generate_series(1, 500) i`, [app.estudioA]);
  await app.priv("insert into cliente(estudio_id, nome, whatsapp, ficticio) values ($1, 'Ana Exemplo 001', '5511900000001', true)", [app.estudioB]);

  let t = performance.now();
  const porNome = await listarClientes(app.banco, app.estudioA, "exemplo 4");
  const msNome = performance.now() - t;
  t = performance.now();
  const porZap = await listarClientes(app.banco, app.estudioA, "(11) 90000-0250");
  const msZap = performance.now() - t;
  t = performance.now();
  const r = await app.pedir("/clientes?q=Exemplo+4", { cookie: app.cookieA });
  const corpo = await r.text();
  const msHttp = performance.now() - t;
  console.log(`# tempos (500 clientes): nome ${msNome.toFixed(1)} ms | WhatsApp ${msZap.toFixed(1)} ms | tela completa ${msHttp.toFixed(1)} ms`);

  assert.equal(porNome.length, 100); // Exemplo 400..499
  assert.deepEqual(porZap.map((c) => c.nome), ["Ana Exemplo 250"]);
  assert.equal(r.status, 200);
  assert.match(corpo, /100 clientes/);
  for (const ms of [msNome, msZap, msHttp]) assert.ok(ms <= 1000, `demorou ${ms} ms`);
  assert.equal((await listarClientes(app.banco, app.estudioA, "")).length, 500);
  assert.equal((await listarClientes(app.banco, app.estudioB, "")).length, 1); // B so ve o proprio
});

test("criterio 2: filtro por tipo de ensaio; filtro de agenda especial visivel e desabilitado (disponivel em breve)", async () => {
  const app = await montarApp();
  await criar(app, app.cookieA, { nome: "Mariana Souza", whatsapp: "(11) 90000-0101", tipo: "gestante" });
  await criar(app, app.cookieA, { nome: "Paula Lima", whatsapp: "(11) 90000-0102", tipo: "familia" });
  await criar(app, app.cookieA, { nome: "Sem Tipo", whatsapp: "(11) 90000-0103" });
  await criar(app, app.cookieB, { nome: "Bruna Gestante B", whatsapp: "(21) 90000-0104", tipo: "gestante" });
  const r = await app.pedir("/clientes?tipo=gestante", { cookie: app.cookieA });
  const t = await r.text();
  assert.match(t, /Mariana Souza/);
  assert.ok(!/Paula Lima|Sem Tipo|Bruna Gestante B/.test(t));
  assert.match(t, /1 cliente</);
  assert.match(t, /<select id="agenda-especial"[^>]*disabled/);
  assert.match(t, /Disponível em breve/);
  const j = await (await app.pedir("/clientes?tipo=familia&q=paula", { cookie: app.cookieA })).text();
  assert.match(j, /Paula Lima/);
  assert.ok(!/Mariana/.test(j));
  const invalido = await (await app.pedir("/clientes?tipo=%27%20or%201%3D1--", { cookie: app.cookieA })).text(); // tipo desconhecido e ignorado
  assert.match(invalido, /3 clientes/);
  assert.equal((await app.pedir("/clientes?tipo=gestante", {})).status, 303); // sem login
});

test("criterio 3: ficha mostra os ensaios da cliente em ordem de data", async () => {
  const app = await montarApp();
  const id = await criar(app, app.cookieA, { nome: "Mariana Souza", whatsapp: "(11) 90000-0101", tipo: "gestante" });
  const ins = (dia: string, status: string) => app.priv(
    "insert into ensaio(estudio_id, cliente_id, tipo, inicio, fim, duracao_min, local_tipo, status) values ($1, $2, 'gestante', $3::timestamptz, $3::timestamptz + interval '60 minutes', 60, 'estudio', $4)",
    [app.estudioA, id, `${dia}T12:00:00Z`, status]);
  await ins("2026-12-10", "confirmado");
  await ins("2026-12-20", "aguardando_sinal");
  await ins("2026-12-15", "realizado");
  const t = await (await app.pedir(`/clientes/${id}`, { cookie: app.cookieA })).text();
  const pos = ["20/12/2026", "15/12/2026", "10/12/2026"].map((d) => t.indexOf(d));
  assert.ok(pos.every((p) => p > 0) && pos[0] < pos[1] && pos[1] < pos[2], `ordem ${pos}`);
  const vazia = await criar(app, app.cookieA, { nome: "Outra Cliente", whatsapp: "(11) 90000-0105" });
  assert.match(await (await app.pedir(`/clientes/${vazia}`, { cookie: app.cookieA })).text(), /Ensaios<\/h2>\s*<p class="muted">Sem registro/);
});

test("criterio 4: arquivar pede confirmacao, esconde da lista e NAO apaga; auditoria registrada", async () => {
  const app = await montarApp();
  const id = await criar(app, app.cookieA, { nome: "Mariana Souza", whatsapp: "(11) 90000-0101", tipo: "gestante" });
  await criar(app, app.cookieA, { nome: "Paula Lima", whatsapp: "(11) 90000-0102" });

  const conf = await app.pedir(`/clientes/${id}/arquivar`, { cookie: app.cookieA });
  assert.equal(conf.status, 200);
  const tConf = await conf.text();
  assert.match(tConf, /Arquivar Mariana Souza\?/);
  assert.match(tConf, /Nada é apagado/);
  assert.match(tConf, /<form method="post" action="\/clientes\/[0-9a-f-]{36}\/arquivar">/);
  // ver a confirmacao (GET) nao arquiva
  assert.match(await (await app.pedir("/clientes", { cookie: app.cookieA })).text(), /Mariana Souza/);

  assert.equal((await app.pedir(`/clientes/${id}/arquivar`, { metodo: "POST", cookie: app.cookieA, origin: "http://evil.example" })).status, 403);
  assert.equal((await app.pedir(`/clientes/${id}/arquivar`, { metodo: "POST", origin: null })).status, 403);
  assert.equal((await app.pedir(`/clientes/${id}/arquivar`, { metodo: "POST", cookie: app.cookieA, campos: { estudio_id: app.estudioB } })).status, 303);

  const lista = await (await app.pedir("/clientes", { cookie: app.cookieA })).text();
  assert.ok(!/Mariana Souza/.test(lista));
  assert.match(lista, /Paula Lima/);
  assert.ok(!/Mariana Souza/.test(await (await app.pedir("/clientes?q=mariana", { cookie: app.cookieA })).text()));
  // nada foi apagado
  const [linha] = await app.priv<{ nome: string; arquivado: boolean }>("select nome, arquivado_em is not null as arquivado from cliente where id = $1", [id]);
  assert.deepEqual(linha, { nome: "Mariana Souza", arquivado: true });
  const ficha = await app.pedir(`/clientes/${id}`, { cookie: app.cookieA });
  assert.equal(ficha.status, 200);
  assert.match(await ficha.text(), /está arquivada/);
  // auditoria so com ids
  const aud = await app.priv<{ acao: string; entidade_id: string; usuario_id: string; detalhes: unknown }>("select acao, entidade_id, usuario_id, detalhes from auditoria where acao = 'cliente_arquivado'");
  assert.equal(aud.length, 1);
  assert.equal(aud[0].entidade_id, id);
  assert.equal(aud[0].usuario_id, app.usuarioA);
  assert.ok(!JSON.stringify(aud[0]).includes("Mariana"));
  // repetir nao duplica auditoria
  await app.pedir(`/clientes/${id}/arquivar`, { metodo: "POST", cookie: app.cookieA });
  assert.equal((await app.priv("select 1 from auditoria where acao = 'cliente_arquivado'")).length, 1);
  // cliente arquivada nao recebe novo ensaio e some do seletor
  const form = await (await app.pedir("/ensaios/novo", { cookie: app.cookieA })).text();
  assert.ok(!/Mariana Souza/.test(form));
  const novo = await app.pedir("/ensaios/novo", { metodo: "POST", cookie: app.cookieA, campos: { cliente: id, tipo: "gestante", data: "2026-12-20", hora: "10:00", duracao: "60", local: "estudio" } });
  assert.equal(novo.status, 400);
  assert.equal((await app.priv("select 1 from ensaio")).length, 0);
});

test("isolamento A x B: B nao ve, nao confirma e nao arquiva cliente de A", async () => {
  const app = await montarApp();
  const id = await criar(app, app.cookieA, { nome: "Mariana Souza", whatsapp: "(11) 90000-0101" });
  assert.equal((await app.pedir(`/clientes/${id}/arquivar`, { cookie: app.cookieB })).status, 404);
  assert.equal((await app.pedir(`/clientes/${id}/arquivar`, { metodo: "POST", cookie: app.cookieB, campos: { estudio_id: app.estudioA } })).status, 404);
  const [l] = await app.priv<{ arquivado: boolean }>("select arquivado_em is not null as arquivado from cliente where id = $1", [id]);
  assert.equal(l.arquivado, false);
  assert.equal((await app.priv("select 1 from auditoria where acao = 'cliente_arquivado'")).length, 0);
  assert.ok(!/Mariana/.test(await (await app.pedir("/clientes?q=mariana", { cookie: app.cookieB })).text()));
  assert.equal((await app.pedir(`/clientes/${id}/arquivar`, { cookie: app.cookieA })).status, 200);
  // B arquivando a propria cliente nao afeta A
  const idB = await criar(app, app.cookieB, { nome: "Bruna B", whatsapp: "(21) 90000-0104" });
  await app.pedir(`/clientes/${idB}/arquivar`, { metodo: "POST", cookie: app.cookieB });
  assert.match(await (await app.pedir("/clientes", { cookie: app.cookieA })).text(), /Mariana Souza/);
  assert.equal((await listarClientes(app.banco, app.estudioB, "")).length, 0);
});
