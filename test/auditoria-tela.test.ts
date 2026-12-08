// US-E1-11 (TSK-0029): todos os eventos do criterio 1 registrados; tela do proprio estudio em ordem decrescente;
// sem edicao pela tela nem pelo banco; sem dado pessoal/sensivel exibido. Dados ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { ROTULO_ACAO, resumoSeguro } from "../src/web/rotas-auditoria.ts";

const NOME_SENSIVEL = "Zuleica Reservada Pessoal";
const ZAP_SENSIVEL = "(11) 98888-7777";
const SAUDE_SENSIVEL = "TEXTO-DE-SAUDE-RESERVADO";

test("criterio 1: login, falha de login, cliente (criar/editar/arquivar), ensaio (criar/editar/remarcar) e consentimento sao registrados", async () => {
  const app = await montarApp(); // o login de A e B ja gerou login_ok
  const f = await app.pedir("/entrar", { metodo: "POST", campos: { email: "ana.teste@exemplo.test", senha: "senha-errada-1" } });
  assert.equal(f.status, 401);
  const post = (caminho: string, campos: Record<string, string>) => app.pedir(caminho, { metodo: "POST", cookie: app.cookieA, campos });
  const c = await post("/clientes/novo", { nome: NOME_SENSIVEL, whatsapp: ZAP_SENSIVEL, tipo: "gestante" });
  const cid = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers.get("location") ?? "")![1];
  assert.equal((await post(`/clientes/${cid}/editar`, { nome: NOME_SENSIVEL + " Silva", whatsapp: ZAP_SENSIVEL })).status, 303);
  assert.equal((await post(`/clientes/${cid}/saude`, { semanas: "33", parto: "", obs_saude: SAUDE_SENSIVEL })).status, 303);
  assert.equal((await post(`/clientes/${cid}/consentimentos`, { fa: "sim", fb: "nao", termo: "Termo ficticio." })).status, 303);
  const e = await post("/ensaios/novo", { cliente: cid, tipo: "gestante", data: "2026-12-20", hora: "10:00", duracao: "60", local: "estudio" });
  const eid = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers.get("location") ?? "")![1];
  assert.equal((await post(`/ensaios/${eid}/status`, { status: "confirmado" })).status, 303);
  assert.equal((await post(`/ensaios/${eid}/remarcar`, { data: "2026-12-21", hora: "11:00" })).status, 303);
  assert.equal((await post(`/clientes/${cid}/arquivar`, {})).status, 303);

  const acoes = (await app.priv<{ acao: string }>("select acao from auditoria where estudio_id = $1", [app.estudioA])).map((x) => x.acao);
  for (const esperado of ["login_ok", "login_falha", "cliente_criado", "cliente_editado", "cliente_arquivado", "ensaio_criado", "ensaio_status_alterado", "ensaio_remarcado", "consentimento_registrado"]) {
    assert.ok(acoes.includes(esperado), `faltou ${esperado}`);
    assert.ok(ROTULO_ACAO[esperado], `sem rotulo para ${esperado}`);
  }
  // cada linha tem usuario, data/hora e tipo de acao
  const linhas = await app.priv<{ usuario_id: string | null; criado_em: Date | null; acao: string }>("select usuario_id, criado_em, acao from auditoria where estudio_id = $1", [app.estudioA]);
  assert.ok(linhas.every((l) => l.usuario_id === app.usuarioA && l.criado_em instanceof Date && l.acao !== ""));
  // nenhum registro guarda nome, WhatsApp ou texto de saude
  const tudo = JSON.stringify(await app.priv("select * from auditoria where estudio_id = $1", [app.estudioA]));
  assert.ok(!tudo.includes("Zuleica") && !tudo.includes("98888") && !tudo.includes(SAUDE_SENSIVEL));
});

test("tela: do proprio estudio, em ordem decrescente, em pt-BR, com links e SEM dado pessoal ou sensivel", async () => {
  const app = await montarApp();
  const post = (caminho: string, campos: Record<string, string>) => app.pedir(caminho, { metodo: "POST", cookie: app.cookieA, campos });
  const c = await post("/clientes/novo", { nome: NOME_SENSIVEL, whatsapp: ZAP_SENSIVEL, email: "zuleica@exemplo.test" });
  const cid = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers.get("location") ?? "")![1];
  await post(`/clientes/${cid}/saude`, { semanas: "33", parto: "", obs_saude: SAUDE_SENSIVEL });
  await post(`/clientes/${cid}/editar`, { nome: NOME_SENSIVEL, whatsapp: ZAP_SENSIVEL, email: "outro@exemplo.test" });
  await post(`/clientes/${cid}/arquivar`, {});
  // evento de B nao pode aparecer em A
  const cb = await app.pedir("/clientes/novo", { metodo: "POST", cookie: app.cookieB, campos: { nome: "Cliente Do Estudio B", whatsapp: "(21) 90000-0001" } });
  assert.equal(cb.status, 303);

  const r = await app.pedir("/auditoria", { cookie: app.cookieA });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  const t = await r.text();
  assert.match(t, /Histórico de ações/);
  // ordem decrescente: arquivada > editada > saude > criada > entrou
  const pos = ["Cliente arquivada", "Cliente editada", "Dados sensíveis da cliente alterados", "Cliente cadastrada", "Entrou no sistema"].map((x) => t.indexOf(x));
  assert.ok(pos.every((p) => p > 0) && pos.every((p, i) => i === 0 || pos[i - 1] < p), `ordem ${pos}`);
  assert.match(t, new RegExp(`href="/clientes/${cid}"`));
  assert.match(t, /Ana Teste/);
  assert.match(t, /campos: e-mail/); // nome do campo editado, nao o valor
  // sem dado pessoal/sensivel e sem dado de B
  for (const proibido of ["Zuleica", "98888", "zuleica@", "outro@exemplo", SAUDE_SENSIVEL, "33 semanas", "Cliente Do Estudio B", "Bia Teste", "bia.teste", "semanas_gestacao"]) assert.ok(!t.includes(proibido), `apareceu ${proibido}`);
  assert.ok(!/<script|style=|<form|\bon\w+=/.test(t), "sem script, estilo inline, formulario ou eventos");
  // B ve so o dele
  const tb = await (await app.pedir("/auditoria", { cookie: app.cookieB })).text();
  assert.match(tb, /Bia Teste/);
  assert.ok(!tb.includes("Ana Teste") && !tb.includes("Cliente arquivada") && !tb.includes(cid));
  assert.match(tb, /Cliente cadastrada/);
});

test("sem edicao pela tela: so GET; sem login redireciona; POST, PUT e outros metodos sao recusados", async () => {
  const app = await montarApp();
  assert.equal((await app.pedir("/auditoria", {})).status, 303);
  for (const metodo of ["POST", "PUT", "PATCH", "DELETE"]) {
    const r = await app.pedir("/auditoria", { metodo, cookie: app.cookieA, campos: { acao: "x", estudio_id: app.estudioB } });
    assert.equal(r.status, 405, metodo);
  }
  const t = await (await app.pedir("/auditoria", { cookie: app.cookieA })).text();
  assert.ok(!/<form|<button|<input/i.test(t));
  assert.equal((await app.priv("select 1 from auditoria where acao = 'x'")).length, 0);
  // parametros de estudio na URL sao ignorados; pagina invalida cai na 1
  const comParam = await app.pedir(`/auditoria?estudio_id=${app.estudioB}&pagina=abc`, { cookie: app.cookieA });
  assert.equal(comParam.status, 200);
  assert.ok(!(await comParam.text()).includes("Bia Teste"));
});

test("sem edicao pelo banco: o app so le e insere; alterar ou remover linhas e recusado ate para o dono", async () => {
  const app = await montarApp();
  const recusa = (sql: string) => app.banco.comEstudio(app.estudioA, (tx) => tx.executar(sql, []));
  await assert.rejects(recusa("update auditoria set acao = 'alterada'"), /permission denied/);
  await assert.rejects(recusa("truncate auditoria"), /recusado/);
  await assert.rejects(app.priv("update auditoria set acao = 'alterada'"), /somente insercao/);
  assert.ok((await app.priv("select 1 from auditoria")).length > 0);
});

test("paginacao: eventos em duas paginas, mais recentes primeiro; resumo seguro descarta dados fora das listas fechadas", async () => {
  const app = await montarApp();
  await app.priv("insert into auditoria(estudio_id, usuario_id, acao, entidade, entidade_id, detalhes, criado_em) select $1, $2, 'cliente_criado', 'cliente', null, '{}'::jsonb, '2030-01-01T00:00:00Z'::timestamptz + (i || ' minutes')::interval from generate_series(1, 60) i", [app.estudioA, app.usuarioA]);
  const p1 = await (await app.pedir("/auditoria", { cookie: app.cookieA })).text();
  assert.match(p1, /Mais antigos/);
  assert.ok(!/Mais recentes/.test(p1));
  const p2 = await (await app.pedir("/auditoria?pagina=2", { cookie: app.cookieA })).text();
  assert.match(p2, /Mais recentes/);
  assert.ok(!/Mais antigos/.test(p2));
  assert.equal((p1.match(/<li class="row">/g) ?? []).length, 50);
  assert.equal((p2.match(/<li class="row">/g) ?? []).length, 11); // 10 de 2030 + 1 login (cada estudio tem o seu)
  assert.ok(p1.includes("31/12/2029 22:00"), "o mais recente (22:00 em Sao Paulo) esta na primeira pagina");
  assert.ok(!p2.includes("31/12/2029 22:00"));
  // detalhes com dado pessoal sao descartados
  assert.equal(resumoSeguro({ acao: "cliente_editado", detalhes: { campos: ["nome", "Zuleica", "observacoes"], nome: "Zuleica", whatsapp: "5511988887777" } }), "campos: nome, observações");
  assert.equal(resumoSeguro({ acao: "saude_cliente_alterada", detalhes: { campos: ["semanas_gestacao"] } }), "");
  assert.equal(resumoSeguro({ acao: "ensaio_status_alterado", detalhes: { de: "cancelado", para: "confirmado", x: "Zuleica" } }), "de Cancelado para Confirmado");
  assert.equal(resumoSeguro({ acao: "ensaio_status_alterado", detalhes: { de: "<script>", para: "confirmado" } }), "");
  assert.equal(resumoSeguro({ acao: "login_ok", detalhes: null }), "");
});
