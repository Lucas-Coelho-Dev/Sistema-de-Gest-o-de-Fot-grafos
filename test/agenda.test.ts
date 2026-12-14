// US-E1-08 (TSK-0026): visoes dia/semana/mes, estudio x externo sem depender so de cor, remarcar com historico e reavaliacao
// de conflito/intervalo, dia como visao padrao, isolamento A x B. Dados ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { auditarEsquema } from "../src/nucleo/banco-esquema.ts";
import { diaValido, inicioSemana, periodoDaVisao, somarDias, somarMeses, diasDoMes } from "../src/nucleo/agenda.ts";

const texto = (r: Response) => r.text();
const idEnsaio = (r: Response) => /^\/ensaios\/([0-9a-f-]{36})\?salvo=1$/.exec(r.headers.get("location") ?? "")?.[1] ?? "";
const idCliente = (r: Response) => /^\/clientes\/([0-9a-f-]{36})\?salvo=1$/.exec(r.headers.get("location") ?? "")?.[1] ?? "";
type App = Awaited<ReturnType<typeof montarApp>>;
async function cliente(a: App, cookie: string, nome = "Mariana Souza", zap = "(11) 90000-0101"): Promise<string> {
  return idCliente(await a.pedir("/clientes/novo", { metodo: "POST", cookie, campos: { nome, whatsapp: zap, tipo: "gestante" } }));
}
const base = (c: string, extra: Record<string, string> = {}) => ({ cliente: c, tipo: "gestante", data: "2026-12-14", hora: "10:00", duracao: "60", local: "estudio", ...extra });
const agendar = (a: App, cookie: string, campos: Record<string, string>) => a.pedir("/ensaios/novo", { metodo: "POST", cookie, campos });
const base20 = (c: string, extra: Record<string, string> = {}) => base(c, { data: "2020-12-14", ...extra }); // TSK-0074: dia que nunca e "hoje"
const ver = (a: App, cookie: string, q: string) => a.pedir(`/agenda${q}`, { cookie });
const contar = async (a: App, t: string) => (await a.priv<{ n: number }>(`select count(*)::int as n from ${t}`))[0].n;

test("datas: segunda a domingo, meses, validacao e periodos", () => {
  assert.equal(inicioSemana("2026-12-14"), "2026-12-14"); // segunda
  assert.equal(inicioSemana("2026-12-20"), "2026-12-14"); // domingo
  assert.equal(inicioSemana("2026-12-13"), "2026-12-07");
  assert.equal(somarDias("2026-12-31", 1), "2027-01-01");
  assert.equal(somarMeses("2026-12-14", 1), "2027-01-01");
  assert.equal(somarMeses("2026-01-31", -1), "2025-12-01");
  assert.equal(diasDoMes("2026-02-10"), 28);
  assert.equal(diasDoMes("2028-02-10"), 29);
  assert.equal(diaValido("2026-02-30"), null);
  assert.equal(diaValido("2019-01-01"), null);
  assert.equal(diaValido("abc"), null);
  assert.equal(diaValido("2026-12-14"), "2026-12-14");
  assert.deepEqual(periodoDaVisao("semana", "2026-12-16"), { de: "2026-12-14", ate: "2026-12-21" });
  assert.deepEqual(periodoDaVisao("mes", "2026-12-16"), { de: "2026-12-01", ate: "2027-01-01" });
  assert.deepEqual(periodoDaVisao("dia", "2026-12-16"), { de: "2026-12-16", ate: "2026-12-17" });
});

test("agenda exige login; so GET; visao invalida ou ausente cai em Dia (padrao do celular)", async () => {
  const a = await montarApp();
  try {
    const r = await a.pedir("/agenda");
    assert.equal(r.status, 303);
    assert.equal(r.headers.get("location"), "/entrar");
    assert.equal((await a.pedir("/agenda", { metodo: "POST", cookie: a.cookieA, campos: {} })).status, 405);
    const padrao = await texto(await ver(a, a.cookieA, "?data=2026-12-14"));
    assert.ok(/<a href="\/agenda\?visao=dia&amp;data=2026-12-14" aria-current="page">Dia<\/a>/.test(padrao), "Dia e a aba ativa por padrao");
    assert.ok(padrao.includes("Segunda, 14/12/2026") && padrao.includes("Sem ensaios neste dia."));
    const ruim = await texto(await ver(a, a.cookieA, "?visao=%3Cscript%3E&data=2026-02-30"));
    assert.ok(/aria-current="page">Dia<\/a>/.test(ruim) && !/<script>/i.test(ruim));
    assert.ok(ruim.includes('aria-label="Dia anterior"') && ruim.includes('aria-label="Próximo dia"'));
    assert.ok(padrao.includes("Semana") && padrao.includes("Mês") && padrao.includes("Hoje"));
  } finally { await a.banco.fechar(); }
});

// TSK-0074: estes dois testes usam dezembro de 2020 (mesmo calendario de dez/2026: dia 14 e segunda, 31 dias, 5 semanas), um mes que
// nunca e "hoje" no relogio real; assim o rotulo da celula nao vira "Dia 14, hoje, ...". O produto nao foi alterado.
test("criterio 1: dia, semana e mes mostram hora, cliente, tipo e status; estudio x externo por texto e contorno", async () => {
  const a = await montarApp();
  try {
    const c1 = await cliente(a, a.cookieA, "Mariana Souza");
    const c2 = await cliente(a, a.cookieA, "Camila Ribeiro", "(11) 90000-0102");
    const e1 = idEnsaio(await agendar(a, a.cookieA, base20(c1, { hora: "09:00" })));
    const e2 = idEnsaio(await agendar(a, a.cookieA, base20(c2, { hora: "11:00", tipo: "recem_nascido", local: "externo", endereco: "Rua Ficticia, 120", duracao: "90" })));
    await agendar(a, a.cookieA, base20(c1, { data: "2020-12-16", hora: "15:30", tipo: "familia" })); // outro dia da semana
    await agendar(a, a.cookieA, base20(c2, { data: "2020-12-29", hora: "08:00" })); // outro dia do mes
    await a.pedir(`/ensaios/${e1}/status`, { metodo: "POST", cookie: a.cookieA, campos: { status: "confirmado" } });
    // dia
    const dia = await texto(await ver(a, a.cookieA, "?visao=dia&data=2020-12-14"));
    assert.ok(dia.includes("<strong>Mariana Souza</strong> · Gestante · 60 min") && dia.includes("<strong>Camila Ribeiro</strong> · Recém-nascido · 90 min"));
    assert.ok(dia.includes(">09:00</time>") && dia.includes(">11:00</time>") && dia.includes("Confirmado") && dia.includes("Aguardando sinal"));
    assert.ok(dia.includes(`href="/ensaios/${e1}"`) && dia.includes(`href="/ensaios/${e2}"`));
    assert.ok(dia.includes('class="where">Estúdio</span>') && dia.includes('class="where where-ext">Externo</span>'), "palavra Estúdio/Externo");
    assert.ok(dia.includes('class="ev ev-ext"') && dia.includes('class="ev"'), "contorno tracejado so no externo");
    assert.ok(dia.includes("Rua Ficticia, 120") && dia.includes("nunca só cor"));
    assert.ok(!dia.includes("15:30") && !dia.includes("08:00</time>"), "so o dia pedido");
    assert.ok(dia.includes("visao=dia&amp;data=2020-12-13") && dia.includes("visao=dia&amp;data=2020-12-15"), "dia anterior e proximo");
    // semana (segunda a domingo)
    const sem = await texto(await ver(a, a.cookieA, "?visao=semana&data=2020-12-17"));
    assert.ok(sem.includes("14/12 a 20/12/2020") && sem.includes("Seg 14/12") && sem.includes("Dom 20/12"));
    assert.ok(sem.includes("09:00 Mariana S.") && sem.includes("11:00 Camila R.") && sem.includes("15:30 Mariana S."));
    assert.ok(sem.includes('class="mini mini-ext"') && sem.includes('class="where where-ext">Externo</span>') && sem.includes('class="where">Estúdio</span>'));
    assert.ok(!sem.includes("08:00 Camila"), "29/12 fora da semana");
    assert.ok(sem.includes("visao=semana&amp;data=2020-12-07") && sem.includes("visao=semana&amp;data=2020-12-21"));
    // mes
    const mes = await texto(await ver(a, a.cookieA, "?visao=mes&data=2020-12-01"));
    assert.ok(mes.includes("Dezembro de 2020") && mes.includes('aria-label="Dia 14, 2 ensaios"') && mes.includes('aria-label="Dia 16, 1 ensaio"') && mes.includes('aria-label="Dia 15, sem ensaios"'));
    assert.ok(mes.includes("11:00 Camila R. (Ext.)") && mes.includes("09:00 Mariana S.") && mes.includes('<li class="ext">'));
    assert.ok(mes.includes('href="/agenda?visao=dia&amp;data=2020-12-14"'));
    assert.ok(mes.includes("visao=mes&amp;data=2021-01-01") && mes.includes("visao=mes&amp;data=2020-11-01"));
    assert.equal((mes.match(/<tr>/g) ?? []).length, 1 + 5, "cabecalho + 5 semanas em dezembro de 2020");
    // cancelado continua visivel, com texto
    await a.pedir(`/ensaios/${e2}/status`, { metodo: "POST", cookie: a.cookieA, campos: { status: "cancelado" } });
    assert.ok((await texto(await ver(a, a.cookieA, "?visao=dia&data=2020-12-14"))).includes("Cancelado"));
    // fuso: 22:30 de Sao Paulo (01:30 UTC do dia seguinte) fica no dia de Sao Paulo
    await agendar(a, a.cookieA, base20(c1, { data: "2020-12-18", hora: "22:30" }));
    assert.ok((await texto(await ver(a, a.cookieA, "?visao=dia&data=2020-12-18"))).includes(">22:30</time>"));
    assert.ok(!(await texto(await ver(a, a.cookieA, "?visao=dia&data=2020-12-19"))).includes("22:30"));
  } finally { await a.banco.fechar(); }
});

test("seguranca da agenda: HTML escapado, sem script ou estilo inline", async () => {
  const a = await montarApp();
  try {
    const c = await cliente(a, a.cookieA, "<script>alert(1)</script> Ana");
    await agendar(a, a.cookieA, base(c, { local: "externo", endereco: '"><img src=x onerror=alert(1)>' }));
    for (const q of ["?visao=dia&data=2026-12-14", "?visao=semana&data=2026-12-14", "?visao=mes&data=2026-12-14"]) {
      const h = await texto(await ver(a, a.cookieA, q));
      assert.ok(!/<script|<img src=x/i.test(h), q);
      assert.ok(!/<[^>]*\s(style|on[a-z]+)=/i.test(h), q + " inline");
    }
    assert.ok((await texto(await ver(a, a.cookieA, "?visao=dia&data=2026-12-14"))).includes("&lt;script&gt;alert(1)&lt;/script&gt; Ana"));
  } finally { await a.banco.fechar(); }
});

test("criterio 2: remarcar mantem duracao, registra 'de ... para ...' e auditoria; igual nao registra; datas invalidas recusadas", async () => {
  const a = await montarApp();
  try {
    const c = await cliente(a, a.cookieA);
    const id = idEnsaio(await agendar(a, a.cookieA, base(c, { hora: "10:00", duracao: "90" })));
    const remarcar = (campos: Record<string, string>, extra: { origin?: string | null; cookie?: string } = {}) =>
      a.pedir(`/ensaios/${id}/remarcar`, { metodo: "POST", cookie: extra.cookie ?? a.cookieA, campos, origin: extra.origin });
    const ficha = await texto(await a.pedir(`/ensaios/${id}`, { cookie: a.cookieA }));
    assert.ok(ficha.includes("Remarcar") && ficha.includes('name="data"') && ficha.includes('value="2026-12-14"') && ficha.includes('value="10:00"') && ficha.includes("duração (90 min) é mantida"));
    assert.ok(!ficha.includes("Remarcado de"));
    const r = await remarcar({ data: "2026-12-15", hora: "14:30" });
    assert.equal(r.status, 303);
    assert.equal(r.headers.get("location"), `/ensaios/${id}?salvo=1`);
    const [e] = await a.priv<{ inicio: Date; fim: Date; duracao_min: number }>("select inicio, fim, duracao_min from ensaio");
    assert.equal(e.inicio.toISOString(), "2026-12-15T17:30:00.000Z", "14:30 de Sao Paulo");
    assert.equal(e.fim.toISOString(), "2026-12-15T19:00:00.000Z", "duracao de 90 min mantida");
    const rem = await a.priv<{ de_inicio: Date; de_fim: Date; para_inicio: Date; para_fim: Date; registrado_por: string; estudio_id: string }>("select * from ensaio_remarcacao");
    assert.equal(rem.length, 1);
    assert.deepEqual([rem[0].de_inicio.toISOString(), rem[0].de_fim.toISOString(), rem[0].para_inicio.toISOString(), rem[0].para_fim.toISOString(), rem[0].registrado_por, rem[0].estudio_id],
      ["2026-12-14T13:00:00.000Z", "2026-12-14T14:30:00.000Z", "2026-12-15T17:30:00.000Z", "2026-12-15T19:00:00.000Z", a.usuarioA, a.estudioA]);
    const h = await texto(await a.pedir(`/ensaios/${id}?salvo=1`, { cookie: a.cookieA }));
    assert.ok(h.includes("Remarcado de 14/12/2026 10:00 para 15/12/2026 14:30") && h.includes("por Ana Teste") && h.includes("Terça, 15/12/2026, 14:30 (90 min)"));
    const aud = await a.priv<{ detalhes: Record<string, unknown>; usuario_id: string; entidade_id: string }>("select detalhes, usuario_id, entidade_id from auditoria where acao = 'ensaio_remarcado'");
    assert.deepEqual(aud.map((x) => [x.usuario_id, x.entidade_id, x.detalhes.de_inicio, x.detalhes.para_inicio]), [[a.usuarioA, id, "2026-12-14T13:00:00.000Z", "2026-12-15T17:30:00.000Z"]]);
    assert.ok(!/Mariana/.test(JSON.stringify(aud)), "auditoria sem dados pessoais");
    // mesmo horario: nada registrado
    assert.equal((await remarcar({ data: "2026-12-15", hora: "14:30" })).status, 303);
    assert.equal(await contar(a, "ensaio_remarcacao"), 1);
    // segunda remarcacao: historico em ordem, mais recente primeiro
    await remarcar({ data: "2026-12-16", hora: "09:00" });
    const h2 = await texto(await a.pedir(`/ensaios/${id}`, { cookie: a.cookieA }));
    assert.ok(h2.indexOf("para 16/12/2026 09:00") < h2.indexOf("para 15/12/2026 14:30"));
    // entradas invalidas: nada muda, digitado fica
    for (const campos of [{ data: "", hora: "" }, { data: "2026-02-30", hora: "10:00" }, { data: "2026-12-15", hora: "25:00" }, { data: "1999-01-01", hora: "10:00" }, { data: "<script>", hora: "10:00" }]) {
      const ruim = await remarcar(campos);
      assert.equal(ruim.status, 400, JSON.stringify(campos));
      const t = await texto(ruim);
      assert.ok(t.includes("informe uma data e uma hora válidas") && !/<script>/i.test(t));
    }
    assert.equal(await contar(a, "ensaio_remarcacao"), 2);
    // login, origem, metodo
    assert.equal((await a.pedir(`/ensaios/${id}/remarcar`, { metodo: "POST", campos: { data: "2026-12-20", hora: "10:00" } })).headers.get("location"), "/entrar");
    for (const origin of [null, "https://evil.example.com"]) assert.equal((await remarcar({ data: "2026-12-20", hora: "10:00" }, { origin })).status, 403);
    assert.equal((await a.pedir(`/ensaios/${id}/remarcar`, { cookie: a.cookieA })).status, 405);
    assert.equal(await contar(a, "ensaio_remarcacao"), 2);
    // historico imutavel
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("update ensaio_remarcacao set de_inicio = now()", [])), /permission denied/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("delete from ensaio_remarcacao", [])), /permission denied/);
    await assert.rejects(a.priv("update ensaio_remarcacao set de_inicio = now()"), /somente insercao/);
    await assert.rejects(a.priv("delete from ensaio_remarcacao"), /somente insercao/);
  } finally { await a.banco.fechar(); }
});

test("remarcar reavalia conflito e intervalo como no agendamento (confirmacao consciente e auditada)", async () => {
  const a = await montarApp();
  try {
    const c1 = await cliente(a, a.cookieA, "Aline Barros", "(11) 90000-0105");
    const c2 = await cliente(a, a.cookieA, "Luciana Prado", "(11) 90000-0109");
    const e1 = idEnsaio(await agendar(a, a.cookieA, base(c1, { hora: "09:00" })));
    const e2 = idEnsaio(await agendar(a, a.cookieA, base(c2, { hora: "13:00" })));
    const remarcar = (id: string, campos: Record<string, string>) => a.pedir(`/ensaios/${id}/remarcar`, { metodo: "POST", cookie: a.cookieA, campos });
    // ocupar o horario de e1 com e2: conflito, nada gravado
    const r = await remarcar(e2, { data: "2026-12-14", hora: "09:30" });
    assert.equal(r.status, 200);
    const h = await texto(r);
    assert.ok(h.includes("Este horário bate com outro ensaio.") && h.includes("Aline Barros") && h.includes(`href="/ensaios/${e1}"`) && h.includes('name="confirmar" value="1"') && h.includes("Confirmar mesmo assim"));
    assert.ok(h.includes('value="09:30"'), "digitado preservado");
    assert.equal(await contar(a, "ensaio_remarcacao"), 0);
    assert.equal((await a.priv<{ inicio: Date }>("select inicio from ensaio where id = $1", [e2]))[0].inicio.toISOString(), "2026-12-14T16:00:00.000Z");
    // o proprio ensaio nao conflita consigo (mover 30 min dentro do proprio horario)
    assert.equal((await remarcar(e1, { data: "2026-12-14", hora: "09:30" })).status, 303);
    // confirmar mesmo assim
    assert.equal((await remarcar(e2, { data: "2026-12-14", hora: "09:45", confirmar: "1" })).status, 303);
    const aud = await a.priv<{ detalhes: Record<string, unknown> }>("select detalhes from auditoria where acao = 'ensaio_remarcado' and entidade_id = $1", [e2]);
    assert.deepEqual([aud[0].detalhes.confirmou_conflito, aud[0].detalhes.confirmou_intervalo_curto], [true, false]);
    assert.equal(await contar(a, "ensaio_remarcacao"), 2);
    // intervalo curto entre externos
    const ext = (hora: string) => base(c1, { data: "2026-12-21", local: "externo", endereco: "Praca Ficticia, 1", hora });
    const x1 = idEnsaio(await agendar(a, a.cookieA, ext("09:00")));
    const x2 = idEnsaio(await agendar(a, a.cookieA, ext("14:00")));
    const ri = await remarcar(x2, { data: "2026-12-21", hora: "10:30" });
    assert.equal(ri.status, 200);
    assert.ok((await texto(ri)).includes("Intervalo curto entre ensaios externos.") && (await a.priv("select 1 from ensaio_remarcacao where ensaio_id = $1", [x2])).length === 0);
    assert.equal((await remarcar(x2, { data: "2026-12-21", hora: "10:30", confirmar: "1" })).status, 303);
    const aud2 = await a.priv<{ detalhes: Record<string, unknown> }>("select detalhes from auditoria where acao = 'ensaio_remarcado' and entidade_id = $1", [x2]);
    assert.deepEqual([aud2[0].detalhes.confirmou_conflito, aud2[0].detalhes.confirmou_intervalo_curto], [false, true]);
    assert.ok(x1);
    // ensaio cancelado nao ocupa horario: remarcar sem aviso (o aviso vem ao reativar, TSK-0038)
    await a.pedir(`/ensaios/${x2}/status`, { metodo: "POST", cookie: a.cookieA, campos: { status: "cancelado" } });
    assert.equal((await remarcar(x2, { data: "2026-12-21", hora: "09:30" })).status, 303);
    const rea = await a.pedir(`/ensaios/${x2}/status`, { metodo: "POST", cookie: a.cookieA, campos: { status: "confirmado" } });
    assert.equal(rea.status, 200, "reativar no horario ocupado avisa");
  } finally { await a.banco.fechar(); }
});

test("isolamento A x B: agenda de A nunca mostra B; A nao remarca ensaio de B; historico de remarcacao protegido por RLS", async () => {
  const a = await montarApp();
  try {
    const cA = await cliente(a, a.cookieA, "Cliente Da A");
    const cB = await cliente(a, a.cookieB, "Cliente Da B", "(21) 98888-7777");
    const eA = idEnsaio(await agendar(a, a.cookieA, base20(cA, { hora: "09:00" })));
    const eB = idEnsaio(await agendar(a, a.cookieB, base20(cB, { hora: "09:00", local: "externo", endereco: "Rua Secreta de B, 9" })));
    for (const q of ["?visao=dia&data=2020-12-14", "?visao=semana&data=2020-12-14", "?visao=mes&data=2020-12-14"]) {
      const h = await texto(await ver(a, a.cookieA, q));
      assert.ok(h.includes("Cliente D") || h.includes("Cliente D".slice(0, 5)), q);
      assert.ok(!/Cliente Da B|Rua Secreta|Cliente B/.test(h) && !h.includes(eB), q);
      const hb = await texto(await ver(a, a.cookieB, q));
      assert.ok(!hb.includes("Cliente Da A") && !hb.includes(eA), q + " (B)");
    }
    const mes = await texto(await ver(a, a.cookieA, "?visao=mes&data=2020-12-14"));
    assert.ok(mes.includes('aria-label="Dia 14, 1 ensaio"'), "so o ensaio de A conta");
    const r = await a.pedir(`/ensaios/${eB}/remarcar`, { metodo: "POST", cookie: a.cookieA, campos: { data: "2020-12-20", hora: "10:00", estudio_id: a.estudioB } });
    assert.equal(r.status, 404);
    assert.equal((await a.priv<{ inicio: Date }>("select inicio from ensaio where id = $1", [eB]))[0].inicio.toISOString(), "2020-12-14T12:00:00.000Z");
    assert.equal(await contar(a, "ensaio_remarcacao"), 0);
    // horario de B nao gera aviso em A
    assert.equal((await a.pedir(`/ensaios/${eA}/remarcar`, { metodo: "POST", cookie: a.cookieA, campos: { data: "2020-12-14", hora: "09:30" } })).status, 303);
    // banco: A nao le nem grava remarcacao de B
    await a.pedir(`/ensaios/${eB}/remarcar`, { metodo: "POST", cookie: a.cookieB, campos: { data: "2020-12-22", hora: "11:00" } });
    assert.equal(await contar(a, "ensaio_remarcacao"), 2);
    await a.banco.comEstudio(a.estudioA, async (tx) => {
      assert.deepEqual((await tx.consultar<{ ensaio_id: string }>("select ensaio_id from ensaio_remarcacao")).map((x) => x.ensaio_id), [eA]);
      assert.equal((await tx.consultar("select * from ensaio_remarcacao where ensaio_id = $1", [eB])).length, 0);
    });
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into ensaio_remarcacao(estudio_id, ensaio_id, de_inicio, de_fim, para_inicio, para_fim, registrado_por) values ($1, $2, now(), now() + interval '1 hour', now(), now() + interval '1 hour', $3)", [a.estudioB, eB, a.usuarioB])), /row-level security/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into ensaio_remarcacao(ensaio_id, de_inicio, de_fim, para_inicio, para_fim, registrado_por) values ($1, now(), now() + interval '1 hour', now(), now() + interval '1 hour', $2)", [eB, a.usuarioA])), /foreign key|row-level security/);
    await a.banco.semEstudio(async (tx) => assert.equal((await tx.consultar("select * from ensaio_remarcacao")).length, 0));
    assert.deepEqual(await auditarEsquema(a.banco), []);
    const t = await a.priv<{ relname: string }>("select relname from pg_class where relname = 'ensaio_remarcacao' and relforcerowsecurity and relrowsecurity");
    assert.equal(t.length, 1);
  } finally { await a.banco.fechar(); }
});
