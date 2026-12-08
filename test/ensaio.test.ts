// US-E1-07 (TSK-0025): agendar ensaio. Criterios 1, 2, 3, 5 e 6 (o 4, cronometro, e medido no aceite). Dados ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { auditarEsquema } from "../src/nucleo/banco-esquema.ts";
import { validarEnsaio } from "../src/nucleo/ensaios.ts";
import { instanteSaoPaulo, partesSaoPaulo } from "../src/nucleo/fuso.ts";

const texto = (r: Response) => r.text();
const idEnsaio = (r: Response) => /^\/ensaios\/([0-9a-f-]{36})\?salvo=1$/.exec(r.headers.get("location") ?? "")?.[1] ?? "";
const idCliente = (r: Response) => /^\/clientes\/([0-9a-f-]{36})\?salvo=1$/.exec(r.headers.get("location") ?? "")?.[1] ?? "";
type App = Awaited<ReturnType<typeof montarApp>>;

async function cliente(a: App, cookie: string, nome = "Mariana Souza", zap = "(11) 90000-0101"): Promise<string> {
  return idCliente(await a.pedir("/clientes/novo", { metodo: "POST", cookie, campos: { nome, whatsapp: zap, tipo: "gestante" } }));
}
const base = (cliente: string, extra: Record<string, string> = {}) => ({ cliente, tipo: "gestante", data: "2026-12-14", hora: "10:00", duracao: "60", local: "estudio", ...extra });
async function agendar(a: App, cookie: string, campos: Record<string, string>): Promise<Response> {
  return a.pedir("/ensaios/novo", { metodo: "POST", cookie, campos });
}
const contar = async (a: App, t: string) => (await a.priv<{ n: number }>(`select count(*)::int as n from ${t}`))[0].n;

// ---------- fuso e validacao ----------
test("fuso: data e hora digitadas valem em America/Sao_Paulo (UTC-3) e voltam iguais", () => {
  assert.equal(instanteSaoPaulo("2026-12-14", "10:00")?.toISOString(), "2026-12-14T13:00:00.000Z");
  assert.equal(instanteSaoPaulo("2026-12-14", "22:30")?.toISOString(), "2026-12-15T01:30:00.000Z");
  assert.deepEqual(partesSaoPaulo(new Date("2026-12-15T01:30:00Z")), { data: "2026-12-14", hora: "22:30" });
  assert.equal(instanteSaoPaulo("2026-02-30", "10:00"), null);
  assert.equal(instanteSaoPaulo("2026-12-14", "25:00"), null);
  assert.equal(instanteSaoPaulo("2026-12-14", "9:00"), null);
});

test("criterio 2: campos obrigatorios, duracao, local externo exige endereco, erros em texto", () => {
  const id = crypto.randomUUID();
  const ok = validarEnsaio({ cliente: id, tipo: "familia", data: "2026-12-14", hora: "09:30", duracao: "90", local: "externo", endereco: " Rua das Flores, 10 ", obs: "levar manta\r\nbranca" });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.valor.inicio.toISOString(), "2026-12-14T12:30:00.000Z");
    assert.equal(ok.valor.fim.toISOString(), "2026-12-14T14:00:00.000Z");
    assert.deepEqual([ok.valor.clienteId, ok.valor.tipo, ok.valor.duracao, ok.valor.local, ok.valor.endereco, ok.valor.observacoes], [id, "familia", 90, "externo", "Rua das Flores, 10", "levar manta\nbranca"]);
  }
  const padrao = validarEnsaio({ cliente: id, tipo: "outro", data: "2026-12-14", hora: "09:30", local: "estudio", endereco: "ignorado no estudio" });
  assert.ok(padrao.ok && padrao.valor.duracao === 60 && padrao.valor.endereco === null);
  const v = validarEnsaio({});
  assert.ok(!v.ok);
  assert.deepEqual(Object.keys(v.ok ? {} : v.erros).sort(), ["cliente", "data", "hora", "local", "tipo"]);
  const e = validarEnsaio({ cliente: id, tipo: "hacker", data: "2026-02-30", hora: "25:00", duracao: "5", local: "externo", endereco: "" });
  assert.ok(!e.ok);
  if (!e.ok) {
    assert.deepEqual(Object.keys(e.erros).sort(), ["data", "duracao", "endereco", "tipo"]);
    assert.ok(e.erros.endereco.includes("informe o endereço do ensaio externo") && e.erros.duracao.includes("entre 15 e 720"));
  }
  assert.ok(!validarEnsaio({ cliente: id, tipo: "outro", data: "2026-12-14", hora: "25:00", local: "estudio" }).ok);
  assert.ok(!validarEnsaio({ cliente: "nao-e-id", tipo: "outro", data: "2026-12-14", hora: "09:00", local: "estudio" }).ok);
  const dupla = validarEnsaio({ cliente: id, n_nome: "Ana Lima", n_zap: "11900000101", tipo: "outro", data: "2026-12-14", hora: "09:00", local: "estudio" });
  assert.ok(!dupla.ok && dupla.erros.cliente.includes("OU"));
  const nova = validarEnsaio({ n_nome: "Ana Lima", n_zap: "(11) 90000-0101", tipo: "outro", data: "2026-12-14", hora: "09:00", local: "estudio" });
  assert.ok(nova.ok && nova.valor.novaCliente?.whatsapp === "5511900000101" && nova.valor.clienteId === null);
  const semZap = validarEnsaio({ n_nome: "Ana Lima", tipo: "outro", data: "2026-12-14", hora: "09:00", local: "estudio" });
  assert.ok(!semZap.ok && semZap.erros.n_zap);
});

// ---------- telas ----------
test("telas de ensaio exigem login (GET e POST), POST exige origem e metodos estranhos sao recusados", async () => {
  const a = await montarApp();
  try {
    const c = await cliente(a, a.cookieA);
    const e = idEnsaio(await agendar(a, a.cookieA, base(c)));
    for (const caminho of ["/ensaios/novo", `/ensaios/${e}`, `/ensaios/${crypto.randomUUID()}`]) {
      const r = await a.pedir(caminho);
      assert.equal(r.status, 303, caminho);
      assert.equal(r.headers.get("location"), "/entrar");
    }
    assert.equal((await a.pedir("/ensaios/novo", { metodo: "POST", campos: base(c) })).headers.get("location"), "/entrar");
    assert.equal((await a.pedir(`/ensaios/${e}/status`, { metodo: "POST", campos: { status: "confirmado" } })).headers.get("location"), "/entrar");
    for (const origin of [null, "https://evil.example.com"]) {
      assert.equal((await a.pedir("/ensaios/novo", { metodo: "POST", cookie: a.cookieA, campos: base(c), origin })).status, 403);
      assert.equal((await a.pedir(`/ensaios/${e}/status`, { metodo: "POST", cookie: a.cookieA, campos: { status: "confirmado" }, origin })).status, 403);
    }
    assert.equal(await contar(a, "ensaio"), 1);
    assert.equal((await a.pedir(`/ensaios/${e}`, { metodo: "POST", cookie: a.cookieA, campos: {} })).status, 405);
    assert.equal((await a.pedir(`/ensaios/${e}/status`, { cookie: a.cookieA })).status, 405);
    assert.equal((await a.pedir(`/ensaios/${e}`, { metodo: "DELETE", cookie: a.cookieA })).status, 405);
    assert.equal((await a.pedir("/ensaios/nao-e-um-id", { cookie: a.cookieA })).status, 404);
  } finally { await a.banco.fechar(); }
});

test("criterios 1, 2 e 3: agenda para cliente existente; ficha mostra tudo em Sao Paulo; status inicial e historico", async () => {
  const a = await montarApp();
  try {
    const c = await cliente(a, a.cookieA);
    const form = await texto(await a.pedir("/ensaios/novo", { cookie: a.cookieA }));
    for (const t of ["Mariana Souza - (11) 90000-0101", "Tipo de ensaio", "Hora de início", "Duração (minutos)", "Endereço (obrigatório se Externo)", "Observações", "Status inicial: Aguardando sinal", "cadastrar uma nova cliente sem sair daqui"]) assert.ok(form.includes(t), t);
    const r = await agendar(a, a.cookieA, base(c, { local: "externo", endereco: "Parque Fictício, portão 2", obs: "Trazer vestido longo", hora: "09:00", duracao: "90" }));
    assert.equal(r.status, 303);
    const id = idEnsaio(r);
    assert.ok(id);
    const [db] = await a.priv<{ inicio: Date; fim: Date; duracao_min: number; local_tipo: string; endereco: string; status: string; estudio_id: string; cliente_id: string; tipo: string }>("select * from ensaio");
    assert.equal(db.inicio.toISOString(), "2026-12-14T12:00:00.000Z", "09:00 de Sao Paulo = 12:00 UTC");
    assert.equal(db.fim.toISOString(), "2026-12-14T13:30:00.000Z");
    assert.deepEqual([db.duracao_min, db.local_tipo, db.endereco, db.status, db.estudio_id, db.cliente_id, db.tipo], [90, "externo", "Parque Fictício, portão 2", "aguardando_sinal", a.estudioA, c, "gestante"]);
    const h = await texto(await a.pedir(`/ensaios/${id}?salvo=1`, { cookie: a.cookieA }));
    for (const t of ["Ensaio de Mariana Souza", "Aguardando sinal", "Segunda, 14/12/2026, 09:00 (90 min)", "Externo · Parque Fictício, portão 2", "Trazer vestido longo", "Gestante", "(11) 90000-0101", "Salvo com sucesso.", "(criado)", "registrado por Ana Teste"]) assert.ok(h.includes(t), t);
    assert.ok(h.includes(`href="/clientes/${c}"`));
    const hist = await a.priv<{ status: string; registrado_por: string; estudio_id: string }>("select status, registrado_por, estudio_id from ensaio_status_historico");
    assert.deepEqual(hist, [{ status: "aguardando_sinal", registrado_por: a.usuarioA, estudio_id: a.estudioA }]);
    const aud = await a.priv<{ acao: string; usuario_id: string; estudio_id: string; entidade_id: string; detalhes: Record<string, unknown> }>("select acao, usuario_id, estudio_id, entidade_id, detalhes from auditoria where acao = 'ensaio_criado'");
    assert.deepEqual(aud.map((x) => [x.usuario_id, x.estudio_id, x.entidade_id]), [[a.usuarioA, a.estudioA, id]]);
    assert.ok(!/Parque|vestido|Mariana/.test(JSON.stringify(aud)), "auditoria sem dados pessoais");
    // a ficha da cliente leva ao agendamento com a cliente ja escolhida
    const fc = await texto(await a.pedir(`/clientes/${c}`, { cookie: a.cookieA }));
    assert.ok(fc.includes(`href="/ensaios/novo?cliente=${c}"`));
    const pre = await texto(await a.pedir(`/ensaios/novo?cliente=${c}`, { cookie: a.cookieA }));
    assert.ok(new RegExp(`<option value="${c}" selected>`).test(pre) && /<option value="gestante" selected>/.test(pre));
  } finally { await a.banco.fechar(); }
});

test("criterio 1: cadastra cliente nova sem sair da tela e agenda na mesma operacao", async () => {
  const a = await montarApp();
  try {
    const r = await agendar(a, a.cookieA, { tipo: "familia", data: "2026-12-14", hora: "15:00", duracao: "60", local: "estudio", n_nome: "Camila Ribeiro", n_zap: "(11) 90000-0102", estudio_id: a.estudioB });
    assert.equal(r.status, 303);
    const [c] = await a.priv<{ id: string; nome: string; whatsapp: string; estudio_id: string; tipo_ensaio: string }>("select id, nome, whatsapp, estudio_id, tipo_ensaio from cliente");
    assert.deepEqual([c.nome, c.whatsapp, c.estudio_id, c.tipo_ensaio], ["Camila Ribeiro", "5511900000102", a.estudioA, "familia"]);
    const [e] = await a.priv<{ cliente_id: string; estudio_id: string }>("select cliente_id, estudio_id from ensaio");
    assert.deepEqual([e.cliente_id, e.estudio_id], [c.id, a.estudioA]);
    assert.deepEqual((await a.priv<{ acao: string }>("select acao from auditoria where acao in ('cliente_criado', 'ensaio_criado') order by id")).map((x) => x.acao), ["cliente_criado", "ensaio_criado"]);
    // dados da cliente nova invalidos: nada e criado e o digitado fica
    const erro = await agendar(a, a.cookieA, { tipo: "familia", data: "2026-12-15", hora: "15:00", local: "estudio", n_nome: "Beatriz Nunes", n_zap: "(11) 9000-01" });
    assert.equal(erro.status, 400);
    const he = await texto(erro);
    assert.ok(he.includes("WhatsApp: o número está incompleto") && he.includes('value="Beatriz Nunes"') && he.includes('value="(11) 9000-01"'));
    assert.equal(await contar(a, "cliente"), 1);
    assert.equal(await contar(a, "ensaio"), 1);
  } finally { await a.banco.fechar(); }
});

test("criterio 2: erros em texto, nada digitado e apagado, nada gravado", async () => {
  const a = await montarApp();
  try {
    const c = await cliente(a, a.cookieA);
    const r = await agendar(a, a.cookieA, { cliente: c, tipo: "familia", data: "2026-12-14", hora: "", duracao: "5", local: "externo", endereco: "", obs: "Texto que nao pode sumir" });
    assert.equal(r.status, 400);
    const h = await texto(r);
    assert.ok(h.includes("Corrija 3 campos") && h.includes("Hora de início: informe a hora.") && h.includes("Duração: use um número de minutos entre 15 e 720.") && h.includes("informe o endereço do ensaio externo"));
    assert.ok(h.includes('value="2026-12-14"') && h.includes('value="5"') && h.includes("Texto que nao pode sumir"));
    assert.ok(/<option value="familia" selected>/.test(h) && new RegExp(`<option value="${c}" selected>`).test(h));
    assert.ok(/name="local" value="externo" checked/.test(h));
    assert.equal(await contar(a, "ensaio"), 0);
    assert.equal(await contar(a, "ensaio_status_historico"), 0);
  } finally { await a.banco.fechar(); }
});

test("criterio 5: conflito de horario avisa e mostra o ensaio em conflito; confirmar mesmo assim e decisao consciente; cancelado libera", async () => {
  const a = await montarApp();
  try {
    const c1 = await cliente(a, a.cookieA, "Aline Barros", "(11) 90000-0105");
    const c2 = await cliente(a, a.cookieA, "Luciana Prado", "(11) 90000-0109");
    const e1 = idEnsaio(await agendar(a, a.cookieA, base(c1, { hora: "09:00" })));
    // encostar (10:00 logo apos 09:00-10:00) nao e conflito
    const encosta = await agendar(a, a.cookieA, base(c2, { hora: "10:00" }));
    assert.equal(encosta.status, 303);
    assert.equal(await contar(a, "ensaio"), 2);
    // 09:30 invade
    const r = await agendar(a, a.cookieA, base(c2, { hora: "09:30" }));
    assert.equal(r.status, 200);
    const h = await texto(r);
    assert.ok(h.includes("Este horário bate com outro ensaio.") && h.includes("Aline Barros") && h.includes(`href="/ensaios/${e1}"`) && h.includes("09:00") && h.includes("10:00"));
    assert.ok(h.includes('name="confirmar" value="1"') && h.includes("Confirmar mesmo assim") && h.includes("Ajustar horário"));
    assert.ok(h.includes('value="09:30"'), "formulario preservado");
    assert.equal(await contar(a, "ensaio"), 2, "nada gravado ate confirmar");
    // confirmar mesmo assim
    const ok = await agendar(a, a.cookieA, base(c2, { hora: "09:30", confirmar: "1" }));
    assert.equal(ok.status, 303);
    assert.equal(await contar(a, "ensaio"), 3);
    const aud = await a.priv<{ detalhes: { confirmou_conflito?: boolean } }>("select detalhes from auditoria where acao = 'ensaio_criado' order by id desc limit 1");
    assert.equal(aud[0].detalhes.confirmou_conflito, true);
    // cancelado e faltou liberam o horario
    await a.pedir(`/ensaios/${e1}/status`, { metodo: "POST", cookie: a.cookieA, campos: { status: "cancelado" } });
    const outro = await a.pedir("/ensaios/novo", { metodo: "POST", cookie: a.cookieA, campos: base(c2, { hora: "09:00", duracao: "30" }) });
    // ainda conflita com o ensaio das 09:30? nao: 09:00-09:30 encosta em 09:30; e o das 09:00 foi cancelado
    assert.equal(outro.status, 303);
  } finally { await a.banco.fechar(); }
});

test("TSK-0038: reativar ensaio cancelado/faltou com horario ocupado ou intervalo curto pede confirmacao consciente e audita", async () => {
  const a = await montarApp();
  try {
    const c1 = await cliente(a, a.cookieA, "Aline Barros", "(11) 90000-0105");
    const c2 = await cliente(a, a.cookieA, "Luciana Prado", "(11) 90000-0109");
    const e1 = idEnsaio(await agendar(a, a.cookieA, base(c1, { hora: "09:00" })));
    await a.pedir(`/ensaios/${e1}/status`, { metodo: "POST", cookie: a.cookieA, campos: { status: "cancelado" } });
    const e2 = idEnsaio(await agendar(a, a.cookieA, base(c2, { hora: "09:00" }))); // horario liberado pelo cancelamento
    const muda = (id: string, campos: Record<string, string>) => a.pedir(`/ensaios/${id}/status`, { metodo: "POST", cookie: a.cookieA, campos });
    const r = await muda(e1, { status: "confirmado" });
    assert.equal(r.status, 200, "sem confirmar: mostra aviso, nao grava");
    const h = await texto(r);
    assert.ok(h.includes("Este horário bate com outro ensaio.") && h.includes("Luciana Prado") && h.includes(`href="/ensaios/${e2}"`) && h.includes('name="confirmar" value="1"') && h.includes("Confirmar mesmo assim"));
    assert.equal((await a.priv<{ status: string }>("select status from ensaio where id = $1", [e1]))[0].status, "cancelado");
    assert.equal(await contar(a, "ensaio_status_historico"), 3);
    // confirmar mesmo assim: grava e audita a decisao
    assert.equal((await muda(e1, { status: "confirmado", confirmar: "1" })).status, 303);
    assert.equal((await a.priv<{ status: string }>("select status from ensaio where id = $1", [e1]))[0].status, "confirmado");
    const aud = await a.priv<{ detalhes: Record<string, unknown> }>("select detalhes from auditoria where acao = 'ensaio_status_alterado' and entidade_id = $1 order by id desc limit 1", [e1]);
    assert.deepEqual(aud[0].detalhes, { de: "cancelado", para: "confirmado", confirmou_conflito: true, confirmou_intervalo_curto: false });
    // faltou -> realizado com horario ocupado tambem avisa; mudanca entre ativos nao reavalia
    await muda(e1, { status: "faltou" });
    assert.equal((await muda(e1, { status: "realizado" })).status, 200);
    await muda(e1, { status: "realizado", confirmar: "1" });
    assert.equal((await muda(e1, { status: "confirmado" })).status, 303, "ativo -> ativo: sem reavaliar");
    // cancelar nunca pede confirmacao; reativar sem ocupacao nao avisa
    const e3 = idEnsaio(await agendar(a, a.cookieA, base(c1, { hora: "14:00" })));
    assert.equal((await muda(e3, { status: "cancelado" })).status, 303);
    assert.equal((await muda(e3, { status: "aguardando_sinal" })).status, 303);
    // intervalo curto entre externos
    const ext = (hora: string) => base(c1, { data: "2026-12-21", local: "externo", endereco: "Praca Ficticia, 1", hora });
    const x1 = idEnsaio(await agendar(a, a.cookieA, ext("09:00")));
    await muda(x1, { status: "cancelado" });
    const x2 = idEnsaio(await agendar(a, a.cookieA, ext("10:30")));
    const ri = await muda(x1, { status: "confirmado" });
    assert.equal(ri.status, 200);
    assert.ok((await texto(ri)).includes("Intervalo curto entre ensaios externos."));
    assert.equal((await muda(x1, { status: "confirmado", confirmar: "1" })).status, 303);
    const aud2 = await a.priv<{ detalhes: Record<string, unknown> }>("select detalhes from auditoria where acao = 'ensaio_status_alterado' and entidade_id = $1 order by id desc limit 1", [x1]);
    assert.deepEqual([aud2[0].detalhes.confirmou_conflito, aud2[0].detalhes.confirmou_intervalo_curto], [false, true]);
    assert.ok(x2);
    // A x B: horario ocupado em B nao gera aviso em A
    const cb = await cliente(a, a.cookieB, "Cliente Da B", "(21) 98888-7777");
    const eb = idEnsaio(await agendar(a, a.cookieB, base(cb, { data: "2026-12-28", hora: "09:00" })));
    const ea = idEnsaio(await agendar(a, a.cookieA, base(c1, { data: "2026-12-28", hora: "09:00" })));
    await muda(ea, { status: "cancelado" });
    assert.equal((await muda(ea, { status: "confirmado" })).status, 303, "o ensaio de B nao existe para A");
    assert.ok(eb);
  } finally { await a.banco.fechar(); }
});

test("criterio 6: intervalo menor que o minimo entre ensaios externos avisa (antes e depois); estudio nao conta; 60 min exatos nao avisa", async () => {
  const a = await montarApp();
  try {
    const c = await cliente(a, a.cookieA);
    const ext = (hora: string, extra: Record<string, string> = {}) => base(c, { local: "externo", endereco: "Praca Ficticia, 1", hora, ...extra });
    assert.equal((await agendar(a, a.cookieA, ext("09:00"))).status, 303); // 09:00-10:00 externo
    const depois = await agendar(a, a.cookieA, ext("10:30")); // folga 30 min
    assert.equal(depois.status, 200);
    const hd = await texto(depois);
    assert.ok(hd.includes("Intervalo curto entre ensaios externos.") && hd.includes("Há 30 minutos entre este e o ensaio anterior") && hd.includes("o mínimo configurado é 60 minutos"));
    assert.ok(!hd.includes("Este horário bate com outro ensaio."));
    assert.equal(await contar(a, "ensaio"), 1);
    assert.equal((await agendar(a, a.cookieA, ext("10:30", { confirmar: "1" }))).status, 303); // decisao consciente (10:30-11:30)
    assert.equal((await agendar(a, a.cookieA, ext("12:30"))).status, 303); // folga exata de 60 min do 10:30-11:30 -> 12:30 (60 min): sem aviso
    const antes = await agendar(a, a.cookieA, ext("07:30", { duracao: "30" })); // 07:30-08:00, folga 60 -> ok
    assert.equal(antes.status, 303);
    const seguinte = await agendar(a, a.cookieA, ext("08:00", { duracao: "30", hora: "08:00" })); // 08:00-08:30: encosta no anterior (folga 0) e folga 30 ate 09:00
    assert.equal(seguinte.status, 200);
    const hs = await texto(seguinte);
    assert.ok(hs.includes("Há 0 minutos entre este e o ensaio anterior") && hs.includes("Há 30 minutos entre este e o ensaio seguinte"));
    // ensaio no estudio (nao externo) nunca gera aviso de intervalo
    const noEstudio = await agendar(a, a.cookieA, base(c, { hora: "08:30", duracao: "30", local: "estudio" }));
    assert.equal(noEstudio.status, 303);
    // so externo x externo: um novo externo ao lado de ensaio de estudio nao avisa
    const ladoEstudio = await agendar(a, a.cookieA, ext("09:00", { data: "2026-12-20", hora: "14:00" }));
    assert.equal(ladoEstudio.status, 303);
    const aud = await a.priv<{ detalhes: { confirmou_intervalo_curto?: boolean } }>("select detalhes from auditoria where acao = 'ensaio_criado' and detalhes ? 'confirmou_intervalo_curto'");
    assert.equal(aud.length, 1);
  } finally { await a.banco.fechar(); }
});

test("criterio 6: o minimo e configuravel na tela de configuracoes (padrao 60) e vale so para o estudio da sessao", async () => {
  const a = await montarApp();
  try {
    const c = await cliente(a, a.cookieA);
    const tela = await texto(await a.pedir("/configuracoes", { cookie: a.cookieA }));
    assert.ok(tela.includes("Intervalo mínimo entre ensaios externos") && tela.includes('name="intervalo_externo"') && tela.includes('value="60"'));
    const campos = (v: string) => ({ nome: "Estudio Ficticio A", whatsapp: "", endereco: "", modelo_confirmar: "Oi {nome_cliente}", modelo_lembrar: "Lembrete {nome_cliente}", intervalo_externo: v });
    for (const ruim of ["-5", "abc", "601", "1.5"]) {
      const r = await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: campos(ruim) });
      assert.equal(r.status, 400, ruim);
      assert.ok((await texto(r)).includes("Intervalo mínimo entre ensaios externos: use um número de minutos entre 0 e 600."));
    }
    assert.equal((await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: campos("20") })).status, 303);
    const ext = (hora: string) => base(c, { local: "externo", endereco: "Rua Ficticia, 2", hora });
    await agendar(a, a.cookieA, ext("09:00"));
    assert.equal((await agendar(a, a.cookieA, ext("10:30"))).status, 303, "folga 30 >= 20: sem aviso");
    assert.equal((await agendar(a, a.cookieA, ext("11:45"))).status, 200, "folga 15 < 20: avisa");
    const t2 = await texto(await agendar(a, a.cookieA, ext("11:45")));
    assert.ok(t2.includes("o mínimo configurado é 20 minutos"));
    // estudio B continua com 60
    const cb = await cliente(a, a.cookieB, "Cliente Da B", "(21) 98888-7777");
    const extB = (hora: string) => base(cb, { local: "externo", endereco: "Rua B, 1", hora });
    await agendar(a, a.cookieB, extB("09:00"));
    assert.equal((await agendar(a, a.cookieB, extB("10:30"))).status, 200);
    // zero desliga o aviso
    await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: campos("0") });
    assert.equal((await agendar(a, a.cookieA, ext("11:45"))).status, 303);
    const aud = await a.priv<{ detalhes: { campos: string[] } }>("select detalhes from auditoria where acao = 'config_estudio_alterada' order by id");
    assert.deepEqual(aud.map((x) => x.detalhes.campos), [["intervalo_externo", "modelo_confirmar", "modelo_lembrar"], ["intervalo_externo"]]);
  } finally { await a.banco.fechar(); }
});

test("criterio 3: mudar status registra no historico (so insercao) com data, quem e auditoria", async () => {
  const a = await montarApp();
  try {
    const c = await cliente(a, a.cookieA);
    const id = idEnsaio(await agendar(a, a.cookieA, base(c)));
    const muda = (status: string) => a.pedir(`/ensaios/${id}/status`, { metodo: "POST", cookie: a.cookieA, campos: { status } });
    assert.equal((await muda("confirmado")).headers.get("location"), `/ensaios/${id}?salvo=1`);
    await muda("confirmado"); // igual: nao cria registro
    await muda("realizado");
    await muda("faltou");
    assert.equal((await muda("inventado")).status, 400);
    assert.equal((await muda("")).status, 400);
    const hist = await a.priv<{ status: string }>("select status from ensaio_status_historico order by id");
    assert.deepEqual(hist.map((x) => x.status), ["aguardando_sinal", "confirmado", "realizado", "faltou"]);
    assert.equal((await a.priv<{ status: string }>("select status from ensaio"))[0].status, "faltou");
    const h = await texto(await a.pedir(`/ensaios/${id}`, { cookie: a.cookieA }));
    assert.equal((h.match(/<li><strong>\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}<\/strong> · /g) ?? []).length, 4);
    assert.ok(h.includes("Faltou") && h.includes("Aguardando sinal (criado)"));
    for (const [rotulo] of [["Aguardando sinal"], ["Confirmado"], ["Realizado"], ["Cancelado"], ["Faltou"]]) assert.ok(h.includes(`>${rotulo}</option>`), rotulo);
    const aud = await a.priv<{ detalhes: { de: string; para: string } }>("select detalhes from auditoria where acao = 'ensaio_status_alterado' order by id");
    assert.deepEqual(aud.map((x) => [x.detalhes.de, x.detalhes.para]), [["aguardando_sinal", "confirmado"], ["confirmado", "realizado"], ["realizado", "faltou"]]);
    // historico imutavel: app sem UPDATE/DELETE e gatilho para o dono do banco
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("update ensaio_status_historico set status = 'confirmado'", [])), /permission denied/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("delete from ensaio_status_historico", [])), /permission denied/);
    await assert.rejects(a.priv("update ensaio_status_historico set status = 'confirmado'"), /somente insercao/);
    await assert.rejects(a.priv("delete from ensaio_status_historico"), /somente insercao/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("delete from ensaio", [])), /permission denied/);
    await assert.rejects(a.priv("update ensaio set status = 'inventado'"), /check/);
  } finally { await a.banco.fechar(); }
});

test("seguranca das telas: HTML escapado, sem script ou estilo inline, ids invalidos 404", async () => {
  const a = await montarApp();
  try {
    const c = await cliente(a, a.cookieA, "<script>alert(1)</script> Ana");
    const id = idEnsaio(await agendar(a, a.cookieA, base(c, { local: "externo", endereco: '"><img src=x onerror=alert(1)>', obs: "<b>negrito</b>" })));
    for (const caminho of [`/ensaios/${id}`, "/ensaios/novo", `/ensaios/novo?cliente=${c}`]) {
      const h = await texto(await a.pedir(caminho, { cookie: a.cookieA }));
      assert.ok(!/<script|<img src=x|<b>negrito/i.test(h), caminho);
      assert.ok(!/<[^>]*\s(style|on[a-z]+)=/i.test(h), caminho + " inline");
    }
    assert.ok((await texto(await a.pedir(`/ensaios/${id}`, { cookie: a.cookieA }))).includes("&lt;script&gt;alert(1)&lt;/script&gt; Ana"));
    const ruim = await texto(await agendar(a, a.cookieA, { cliente: c, tipo: "x", data: "<script>", hora: "09:00", local: "estudio" }));
    assert.ok(!/<script>/i.test(ruim));
    assert.equal((await a.pedir(`/ensaios/${crypto.randomUUID()}`, { cookie: a.cookieA })).status, 404);
    assert.equal((await a.pedir(`/ensaios/novo/status`, { cookie: a.cookieA })).status, 404);
  } finally { await a.banco.fechar(); }
});

// ---------- isolamento A x B ----------
test("isolamento A x B (telas): A nao ve, nao abre, nao muda nem agenda sobre dados de B; avisos ignoram o estudio B", async () => {
  const a = await montarApp();
  try {
    const cA = await cliente(a, a.cookieA, "Cliente Da A");
    const cB = await cliente(a, a.cookieB, "Cliente Da B", "(21) 98888-7777");
    const eB = idEnsaio(await agendar(a, a.cookieB, base(cB, { hora: "09:00", local: "externo", endereco: "Rua Secreta de B, 9", obs: "segredo de B" })));
    // A nao abre nem muda o ensaio de B
    for (const caminho of [`/ensaios/${eB}`]) {
      const r = await a.pedir(caminho, { cookie: a.cookieA });
      assert.equal(r.status, 404);
      const h = await texto(r);
      assert.ok(!/Cliente Da B|segredo de B|Rua Secreta/.test(h));
    }
    const m = await a.pedir(`/ensaios/${eB}/status`, { metodo: "POST", cookie: a.cookieA, campos: { status: "cancelado", estudio_id: a.estudioB } });
    assert.equal(m.status, 404);
    assert.equal((await a.priv<{ status: string }>("select status from ensaio where id = $1", [eB]))[0].status, "aguardando_sinal");
    assert.equal(await contar(a, "ensaio_status_historico"), 1);
    // o formulario de A nao oferece clientes de B
    const form = await texto(await a.pedir("/ensaios/novo", { cookie: a.cookieA }));
    assert.ok(form.includes("Cliente Da A") && !form.includes("Cliente Da B") && !form.includes(cB));
    assert.ok(!(await texto(await a.pedir(`/ensaios/novo?cliente=${cB}`, { cookie: a.cookieA }))).includes("Cliente Da B"));
    // A nao agenda para cliente de B
    const r = await agendar(a, a.cookieA, base(cB, { hora: "15:00", estudio_id: a.estudioB }));
    assert.equal(r.status, 400);
    assert.ok((await texto(r)).includes("Cliente: escolha uma cliente da lista."));
    assert.equal(await contar(a, "ensaio"), 1);
    // mesmo horario em A: sem aviso de conflito nem de intervalo (o ensaio de B nao existe para A)
    const ext = await agendar(a, a.cookieA, base(cA, { hora: "09:00", local: "externo", endereco: "Rua A, 1" }));
    assert.equal(ext.status, 303);
    const seguinte = await agendar(a, a.cookieA, base(cA, { hora: "10:15", local: "externo", endereco: "Rua A, 1" }));
    assert.equal(seguinte.status, 200, "esse sim avisa: e o proprio ensaio de A");
    const hs = await texto(seguinte);
    assert.ok(!/Cliente Da B|Rua Secreta/.test(hs) && hs.includes("Cliente Da A"));
    // estudio_id do formulario e ignorado
    const ok = idEnsaio(await agendar(a, a.cookieA, base(cA, { hora: "18:00", estudio_id: a.estudioB })));
    assert.equal((await a.priv<{ estudio_id: string }>("select estudio_id from ensaio where id = $1", [ok]))[0].estudio_id, a.estudioA);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from ensaio where estudio_id = $1", [a.estudioB]))[0].n, 1);
    // e o contrario
    assert.equal((await a.pedir(`/ensaios/${ok}`, { cookie: a.cookieB })).status, 404);
  } finally { await a.banco.fechar(); }
});

test("isolamento A x B (banco): ensaio e historico de B invisiveis e nao criaveis por A; intervalo configurado e por estudio", async () => {
  const a = await montarApp();
  try {
    const cA = await cliente(a, a.cookieA, "Cliente Da A");
    const cB = await cliente(a, a.cookieB, "Cliente Da B", "(21) 98888-7777");
    const eA = idEnsaio(await agendar(a, a.cookieA, base(cA)));
    const eB = idEnsaio(await agendar(a, a.cookieB, base(cB)));
    await a.banco.comEstudio(a.estudioA, async (tx) => {
      assert.deepEqual((await tx.consultar<{ id: string }>("select id from ensaio")).map((x) => x.id), [eA], "lista");
      assert.equal((await tx.consultar("select * from ensaio where id = $1", [eB])).length, 0, "ler por identificador");
      assert.equal((await tx.consultar("select * from ensaio where estudio_id = $1", [a.estudioB])).length, 0);
      assert.equal((await tx.consultar("select * from ensaio_status_historico where ensaio_id = $1", [eB])).length, 0);
      assert.equal((await tx.consultar("update ensaio set status = 'cancelado' where id = $1 returning 1", [eB])).length, 0, "alterar");
    });
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into ensaio(estudio_id, cliente_id, tipo, inicio, fim, duracao_min, local_tipo, status) values ($1, $2, 'outro', now(), now() + interval '1 hour', 60, 'estudio', 'confirmado')", [a.estudioB, cB])), /row-level security/, "criar em B");
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into ensaio(cliente_id, tipo, inicio, fim, duracao_min, local_tipo, status) values ($1, 'outro', now(), now() + interval '1 hour', 60, 'estudio', 'confirmado')", [cB])), /foreign key|row-level security/, "ensaio de A para cliente de B");
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into ensaio_status_historico(estudio_id, ensaio_id, status, registrado_por) values ($1, $2, 'confirmado', $3)", [a.estudioB, eB, a.usuarioB])), /row-level security/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into ensaio_status_historico(ensaio_id, status, registrado_por) values ($1, 'confirmado', $2)", [eB, a.usuarioA])), /foreign key|row-level security/, "historico de A apontando para ensaio de B");
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("update ensaio set estudio_id = $1 where id = $2", [a.estudioB, eA])), /row-level security/, "mover para B");
    await a.banco.semEstudio(async (tx) => {
      assert.equal((await tx.consultar("select * from ensaio")).length, 0);
      assert.equal((await tx.consultar("select * from ensaio_status_historico")).length, 0);
    });
    assert.equal(await contar(a, "ensaio"), 2);
    assert.equal(await contar(a, "ensaio_status_historico"), 2);
    // intervalo minimo por estudio
    await a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into config_estudio(intervalo_externo_min) values (15) on conflict (estudio_id) do update set intervalo_externo_min = 15", []));
    const cfg = await a.priv<{ estudio_id: string; intervalo_externo_min: number }>("select estudio_id, intervalo_externo_min from config_estudio order by estudio_id");
    assert.deepEqual(cfg.filter((x) => x.estudio_id === a.estudioA).map((x) => x.intervalo_externo_min), [15]);
    assert.ok(cfg.filter((x) => x.estudio_id === a.estudioB).every((x) => x.intervalo_externo_min === 60));
  } finally { await a.banco.fechar(); }
});

test("esquema: ensaio e ensaio_status_historico passam no meta-teste (estudio_id NOT NULL, RLS forcada, politica)", async () => {
  const a = await montarApp();
  try {
    assert.deepEqual(await auditarEsquema(a.banco), []);
    const t = await a.priv<{ tabela: string }>("select relname as tabela from pg_class where relname in ('ensaio', 'ensaio_status_historico') and relforcerowsecurity and relrowsecurity order by 1");
    assert.deepEqual(t.map((x) => x.tabela), ["ensaio", "ensaio_status_historico"]);
    const n = await a.priv<{ attnotnull: boolean }>("select a.attnotnull from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relname in ('ensaio', 'ensaio_status_historico') and a.attname = 'estudio_id'");
    assert.equal(n.length, 2);
    assert.ok(n.every((x) => x.attnotnull));
  } finally { await a.banco.fechar(); }
});
