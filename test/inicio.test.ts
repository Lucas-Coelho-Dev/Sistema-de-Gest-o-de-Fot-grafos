// US-E1-09 (TSK-0027): Inicio com o dia. Hoje, proximos 7 dias, "aguardando sinal" alem do prazo configuravel, blocos em breve. Dados ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { dadosInicio } from "../src/nucleo/inicio.ts";
import { validarConfig } from "../src/nucleo/estudio-config.ts";

type App = Awaited<ReturnType<typeof montarApp>>;

async function cliente(app: App, estudio: string, nome: string): Promise<string> {
  const [c] = await app.priv<{ id: string }>("insert into cliente(estudio_id, nome, whatsapp, ficticio) values ($1, $2, '5511900000001', true) returning id", [estudio, nome]);
  return c.id;
}
/** Insere ensaio (inicio em ISO UTC) e seu historico; "desde" e o instante em que ficou no status atual. */
async function ensaio(app: App, estudio: string, usuario: string, clienteId: string, inicio: string, status: string, desde: string): Promise<string> {
  const [e] = await app.priv<{ id: string }>(
    "insert into ensaio(estudio_id, cliente_id, tipo, inicio, fim, duracao_min, local_tipo, status, ficticio) values ($1, $2, 'familia', $3::timestamptz, $3::timestamptz + interval '60 minutes', 60, 'estudio', $4, true) returning id",
    [estudio, clienteId, inicio, status]);
  await app.priv("insert into ensaio_status_historico(estudio_id, ensaio_id, status, registrado_por, criado_em) values ($1, $2, $3, $4, $5::timestamptz)", [estudio, e.id, status, usuario, desde]);
  return e.id;
}

const AGORA = new Date("2026-12-07T15:00:00Z"); // segunda 07/12/2026, 12:00 em Sao Paulo

test("criterio 1: hoje, proximos 7 dias (dia civil de Sao Paulo), sem cancelados/faltou, em ordem de horario", async () => {
  const app = await montarApp();
  const c = await cliente(app, app.estudioA, "Mariana Souza");
  const mk = (inicio: string, status = "confirmado") => ensaio(app, app.estudioA, app.usuarioA, c, inicio, status, "2026-12-07T10:00:00Z");
  const hojeTarde = await mk("2026-12-07T23:00:00Z"); // 20:00 SP
  const hojeManha = await mk("2026-12-07T12:00:00Z"); // 09:00 SP
  await mk("2026-12-08T02:30:00Z"); // 07/12 23:30 SP: ainda HOJE
  const amanha = await mk("2026-12-08T13:00:00Z");
  const dia7 = await mk("2026-12-14T20:00:00Z"); // 14/12 17:00 SP: dentro (hoje + 7)
  await mk("2026-12-15T13:00:00Z"); // hoje + 8: fora
  await mk("2026-12-06T13:00:00Z"); // ontem: fora
  await mk("2026-12-07T14:00:00Z", "cancelado");
  await mk("2026-12-09T14:00:00Z", "faltou");
  const d = await dadosInicio(app.banco, app.estudioA, AGORA);
  assert.equal(d.hoje, "2026-12-07");
  assert.deepEqual(d.ensaiosHoje.map((e) => e.id).slice(0, 2), [hojeManha, hojeTarde]);
  assert.equal(d.ensaiosHoje.length, 3);
  assert.equal(d.proximos.length, 2);
  assert.deepEqual(d.proximos.map((e) => e.id), [amanha, dia7]);
});

test("criterio 1: aguardando sinal alem do prazo (padrao 3 dias; exatamente 3 conta; confirmado nao conta)", async () => {
  const app = await montarApp();
  const c = await cliente(app, app.estudioA, "Paula Lima");
  const velho = await ensaio(app, app.estudioA, app.usuarioA, c, "2026-12-20T13:00:00Z", "aguardando_sinal", "2026-12-03T15:00:00Z"); // 4 dias
  const limite = await ensaio(app, app.estudioA, app.usuarioA, c, "2026-12-21T13:00:00Z", "aguardando_sinal", "2026-12-04T15:00:00Z"); // 3 dias exatos
  await ensaio(app, app.estudioA, app.usuarioA, c, "2026-12-22T13:00:00Z", "aguardando_sinal", "2026-12-05T15:00:00Z"); // 2 dias
  await ensaio(app, app.estudioA, app.usuarioA, c, "2026-12-23T13:00:00Z", "confirmado", "2026-11-20T15:00:00Z"); // nao esta aguardando
  const d = await dadosInicio(app.banco, app.estudioA, AGORA);
  assert.deepEqual(d.esperandoSinal.map((e) => [e.id, e.dias]), [[velho, 4], [limite, 3]]);
  assert.equal(d.prazoSinalDias, 3);
});

test("prazo configuravel: a tela de configuracoes grava (1 a 60 dias), valida e audita; o Inicio passa a usar o novo prazo", async () => {
  const app = await montarApp();
  assert.ok(!validarConfig({ nome: "E", whatsapp: "", endereco: "", modelo_confirmar: "Oi {nome_cliente}", modelo_lembrar: "Oi {nome_cliente}", prazo_sinal: "0" }).ok);
  assert.ok(!validarConfig({ nome: "E", whatsapp: "", endereco: "", modelo_confirmar: "Oi {nome_cliente}", modelo_lembrar: "Oi {nome_cliente}", prazo_sinal: "61" }).ok);
  assert.ok(!validarConfig({ nome: "E", whatsapp: "", endereco: "", modelo_confirmar: "Oi {nome_cliente}", modelo_lembrar: "Oi {nome_cliente}", prazo_sinal: "abc" }).ok);
  const tela = await (await app.pedir("/configuracoes", { cookie: app.cookieA })).text();
  assert.ok(tela.includes('name="prazo_sinal"') && tela.includes('value="3"'));
  const c = await cliente(app, app.estudioA, "Paula Lima");
  await ensaio(app, app.estudioA, app.usuarioA, c, "2026-12-22T13:00:00Z", "aguardando_sinal", "2026-12-05T15:00:00Z"); // 2 dias
  assert.equal((await dadosInicio(app.banco, app.estudioA, AGORA)).esperandoSinal.length, 0);
  const campos = (prazo: string) => ({ nome: "Estudio Ficticio A", whatsapp: "", endereco: "", modelo_confirmar: "Oi {nome_cliente}", modelo_lembrar: "Lembrete {nome_cliente}", intervalo_externo: "60", prazo_sinal: prazo });
  const ruim = await app.pedir("/configuracoes", { metodo: "POST", cookie: app.cookieA, campos: campos("99") });
  assert.equal(ruim.status, 400);
  assert.match(await ruim.text(), /Prazo do sinal: use um número de dias entre 1 e 60/);
  assert.equal((await app.pedir("/configuracoes", { metodo: "POST", cookie: app.cookieA, campos: campos("1") })).status, 303);
  const d = await dadosInicio(app.banco, app.estudioA, AGORA);
  assert.equal(d.prazoSinalDias, 1);
  assert.equal(d.esperandoSinal.length, 1);
  const aud = await app.priv<{ detalhes: { campos: string[] } }>("select detalhes from auditoria where acao = 'config_estudio_alterada' and estudio_id = $1 order by id", [app.estudioA]);
  assert.ok(aud.some((a) => a.detalhes.campos.includes("prazo_sinal")));
  // B continua com o padrao
  assert.equal((await dadosInicio(app.banco, app.estudioB, AGORA)).prazoSinalDias, 3);
});

test("criterio 2 e 3: tela com blocos, links para a ficha do ensaio (1 toque) e Dinheiro/Galerias 'Disponivel em breve'", async () => {
  const app = await montarApp();
  const c = await cliente(app, app.estudioA, "Mariana <b>Souza</b>");
  const agora = Date.now();
  const hoje = await ensaio(app, app.estudioA, app.usuarioA, c, new Date(agora).toISOString(), "confirmado", new Date(agora).toISOString());
  const prox = await ensaio(app, app.estudioA, app.usuarioA, c, new Date(agora + 3 * 86400000).toISOString(), "confirmado", new Date(agora).toISOString());
  const espera = await ensaio(app, app.estudioA, app.usuarioA, c, new Date(agora + 30 * 86400000).toISOString(), "aguardando_sinal", new Date(agora - 10 * 86400000).toISOString());
  const r = await app.pedir("/inicio", { cookie: app.cookieA });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  const t = await r.text();
  for (const id of [hoje, prox, espera]) assert.ok(t.includes(`href="/ensaios/${id}"`), `link do ensaio ${id}`);
  assert.match(t, /Ensaios de hoje/);
  assert.match(t, /Próximos 7 dias/);
  assert.match(t, /Aguardando sinal há mais de 3 dias/);
  assert.match(t, /aguardando há 10 dias/);
  assert.match(t, /Dinheiro<\/h2><p class="muted">Disponível em breve\./);
  assert.match(t, /Galerias<\/h2><p class="muted">Disponível em breve\./);
  assert.match(t, /Olá, Ana Teste!/);
  assert.ok(!t.includes("<b>Souza</b>") && t.includes("&lt;b&gt;Souza&lt;/b&gt;"), "nome escapado");
  assert.ok(!/<script|style=|\bon\w+=/.test(t));
  // dia vazio
  const vazio = await (await app.pedir("/inicio", { cookie: app.cookieB })).text();
  assert.match(vazio, /Nenhum ensaio hoje\./);
  assert.match(vazio, /Nenhum ensaio esperando sinal além do prazo\./);
  assert.equal((await app.pedir("/inicio", {})).status, 303);
  assert.equal((await app.pedir("/inicio", { metodo: "POST", cookie: app.cookieA })).status, 405);
});

test("isolamento A x B: o Inicio de B nao mostra ensaios, clientes nem pendencias de A", async () => {
  const app = await montarApp();
  const c = await cliente(app, app.estudioA, "Cliente Secreta A");
  const agora = Date.now();
  await ensaio(app, app.estudioA, app.usuarioA, c, new Date(agora).toISOString(), "confirmado", new Date(agora).toISOString());
  await ensaio(app, app.estudioA, app.usuarioA, c, new Date(agora + 86400000 * 2).toISOString(), "aguardando_sinal", new Date(agora - 20 * 86400000).toISOString());
  const tB = await (await app.pedir("/inicio", { cookie: app.cookieB })).text();
  assert.ok(!tB.includes("Cliente Secreta A") && !/ensaios\/[0-9a-f]{8}-/.test(tB));
  const dB = await dadosInicio(app.banco, app.estudioB, new Date());
  assert.deepEqual([dB.ensaiosHoje.length, dB.proximos.length, dB.esperandoSinal.length], [0, 0, 0]);
  const dA = await dadosInicio(app.banco, app.estudioA, new Date());
  assert.deepEqual([dA.ensaiosHoje.length, dA.proximos.length, dA.esperandoSinal.length], [1, 1, 1]);
});
