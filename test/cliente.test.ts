// US-E1-04 (TSK-0022): cadastro de cliente. Criterios 1, 2, 3 e 5; estudio automatico (US-E1-02 item 4); auditoria. Dados ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { auditarEsquema } from "../src/nucleo/banco-esquema.ts";
import { validarCliente } from "../src/nucleo/clientes.ts";
import { validarDataNascimento, validarNomePessoa } from "../src/nucleo/validacao.ts";

const MARIANA = { nome: "Mariana Souza", whatsapp: "(11) 90000-0101", tipo: "gestante" };
const idDe = (r: Response) => /^\/clientes\/([0-9a-f-]{36})\?salvo=1$/.exec(r.headers.get("location") ?? "")?.[1] ?? "";
const texto = (r: Response) => r.text();
const HOJE = new Date("2026-12-07T12:00:00Z");

// ---------- validacao (criterios 1, 2 e 5) ----------
test("criterio 1: so nome e WhatsApp sao obrigatorios", () => {
  const ok = validarCliente({ nome: "Ana Lima", whatsapp: "11900000101" }, HOJE);
  assert.ok(ok.ok);
  assert.deepEqual(ok.ok && ok.valor, { nome: "Ana Lima", whatsapp: "5511900000101", email: null, tipo_ensaio: null, como_conheceu: null, responsaveis: null, observacoes: null, filhos: [] });
  const v = validarCliente({}, HOJE);
  assert.ok(!v.ok);
  assert.deepEqual(Object.keys(v.ok ? {} : v.erros).sort(), ["nome", "whatsapp"]);
  assert.ok(!validarCliente({ nome: "Ana", whatsapp: "" }, HOJE).ok);
  assert.ok(!validarCliente({ nome: "", whatsapp: "11900000101" }, HOJE).ok);
});

test("criterio 5: nomes e WhatsApp invalidos dao erro em texto claro", () => {
  for (const [nome, parte] of [["", "informe o nome"], ["A", "pelo menos 2"], ["1234", "com letras"], ["x".repeat(121), "no máximo 120"], ["Ana\u0007", "não podem ser usados"]] as const) {
    const r = validarNomePessoa(nome);
    assert.ok(!r.ok && r.erro.includes(parte), `${JSON.stringify(nome)} -> ${JSON.stringify(r)}`);
  }
  assert.ok(validarNomePessoa("  Maria   da Silva ").ok && (validarNomePessoa("  Maria   da Silva ") as { valor: string }).valor === "Maria da Silva");
  assert.ok(validarNomePessoa("José D'Ávila-Neto").ok);
  const w = validarCliente({ nome: "Ana Lima", whatsapp: "(11) 9000-01" }, HOJE);
  assert.ok(!w.ok && /WhatsApp: o número está incompleto/.test(w.erros.whatsapp));
});

test("criterio 2: campos disponiveis (e-mail, tipo, como conheceu, responsaveis, observacoes, filhos) e sua validacao", () => {
  const v = validarCliente({ nome: "Ana Lima", whatsapp: "11900000101", email: " ANA@Exemplo.Test ", tipo: "recem_nascido", conheceu: "Instagram", responsaveis: "Ana e Beto", obs: "Prefere manha\r\nsem flash",
    filho_nome_1: "Caio", filho_nasc_1: "2026-10-01", filho_nome_2: "Duda", filho_nasc_2: "15/03/2024" }, HOJE);
  assert.ok(v.ok);
  if (v.ok) {
    assert.equal(v.valor.email, "ana@exemplo.test");
    assert.equal(v.valor.tipo_ensaio, "recem_nascido");
    assert.equal(v.valor.observacoes, "Prefere manha\nsem flash");
    assert.deepEqual(v.valor.filhos, [{ nome: "Caio", nascimento: "2026-10-01" }, { nome: "Duda", nascimento: "2024-03-15" }]);
  }
  const e = validarCliente({ nome: "Ana Lima", whatsapp: "11900000101", email: "ana@", tipo: "hacker", filho_nome_1: "", filho_nasc_1: "2020-01-01", filho_nome_2: "Duda", filho_nasc_2: "31/02/2020", filho_nome_3: "Eva", filho_nasc_3: "2099-01-01" }, HOJE);
  assert.ok(!e.ok);
  if (!e.ok) assert.deepEqual(Object.keys(e.erros).sort(), ["email", "filho_nasc_2", "filho_nasc_3", "filho_nome_1", "tipo"]);
  assert.ok(validarDataNascimento("1850-01-01", "Data", HOJE).ok === false);
  assert.deepEqual(validarDataNascimento("", "Data", HOJE), { ok: true, valor: null });
  for (const t of ["gestante", "recem_nascido", "familia", "datas_comemorativas", "outro"]) assert.ok(validarCliente({ nome: "Ana Lima", whatsapp: "11900000101", tipo: t }, HOJE).ok);
});

// ---------- telas e persistencia (criterios 3 e 5, auditoria) ----------
test("telas de cliente exigem login (GET e POST) e POST exige origem", async () => {
  const a = await montarApp();
  try {
    for (const c of ["/clientes", "/clientes/novo", `/clientes/${crypto.randomUUID()}`, `/clientes/${crypto.randomUUID()}/editar`]) {
      const r = await a.pedir(c);
      assert.equal(r.status, 303, c);
      assert.equal(r.headers.get("location"), "/entrar");
    }
    assert.equal((await a.pedir("/clientes/novo", { metodo: "POST", campos: MARIANA })).headers.get("location"), "/entrar");
    for (const origin of [null, "https://evil.example.com"]) assert.equal((await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos: MARIANA, origin })).status, 403);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from cliente"))[0].n, 0);
  } finally { await a.banco.fechar(); }
});

test("criterio 3: cliente salva aparece na ficha, na lista e na busca (nome e parte do WhatsApp)", async () => {
  const a = await montarApp();
  try {
    const vazia = await texto(await a.pedir("/clientes", { cookie: a.cookieA }));
    assert.ok(vazia.includes("Você ainda não cadastrou nenhuma cliente."));
    const r = await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos: { ...MARIANA, email: "mariana@exemplo.test", conheceu: "Indicacao de amiga", responsaveis: "Mariana", obs: "Prefere manha", filho_nome_1: "Caio", filho_nasc_1: "2026-10-01" } });
    assert.equal(r.status, 303);
    const id = idDe(r);
    assert.ok(id);
    await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos: { nome: "Camila Ribeiro", whatsapp: "(11) 90000-0102" } });
    const ficha = await texto(await a.pedir(`/clientes/${id}?salvo=1`, { cookie: a.cookieA }));
    for (const t of ["Mariana Souza", "(11) 90000-0101", "mariana@exemplo.test", "Gestante", "Indicacao de amiga", "Prefere manha", "Caio", "01/10/2026", "Salvo com sucesso."]) assert.ok(ficha.includes(t), t);
    const lista = await texto(await a.pedir("/clientes", { cookie: a.cookieA }));
    assert.ok(lista.includes("2 clientes") && lista.includes("Mariana Souza") && lista.includes("Camila Ribeiro") && lista.includes(`href="/clientes/${id}"`));
    const porNome = await texto(await a.pedir("/clientes?q=mari", { cookie: a.cookieA }));
    assert.ok(porNome.includes("Mariana Souza") && !porNome.includes("Camila Ribeiro") && porNome.includes("1 cliente"));
    const porZap = await texto(await a.pedir("/clientes?q=" + encodeURIComponent("0102"), { cookie: a.cookieA }));
    assert.ok(porZap.includes("Camila Ribeiro") && !porZap.includes("Mariana Souza"));
    const nada = await texto(await a.pedir("/clientes?q=zzz", { cookie: a.cookieA }));
    assert.ok(nada.includes("Nada encontrado."));
    // curingas do SQL sao texto comum
    const curinga = await texto(await a.pedir("/clientes?q=" + encodeURIComponent("%"), { cookie: a.cookieA }));
    assert.ok(curinga.includes("Nada encontrado."));
  } finally { await a.banco.fechar(); }
});

test("criterio 5: erros em texto, nada digitado e apagado, nada gravado (cadastro e edicao)", async () => {
  const a = await montarApp();
  try {
    const campos = { nome: "", whatsapp: "(11) 9000-01", tipo: "familia", email: "sem-arroba", obs: "Texto que nao pode sumir", filho_nome_1: "Caio", filho_nasc_1: "31/02/2020" };
    const r = await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos });
    assert.equal(r.status, 400);
    const h = await texto(r);
    assert.ok(h.includes("Corrija 4 campos"));
    assert.ok(h.includes("Nome: informe o nome.") && h.includes("WhatsApp: o número está incompleto") && h.includes("E-mail: digite um e-mail válido") && h.includes("digite uma data válida"));
    assert.ok(h.includes('value="(11) 9000-01"') && h.includes('value="sem-arroba"') && h.includes('value="Caio"') && h.includes("Texto que nao pode sumir"));
    assert.ok(/<option value="familia" selected>/.test(h), "tipo escolhido mantido");
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from cliente"))[0].n, 0);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from auditoria where acao like 'cliente_%'"))[0].n, 0);
    // edicao invalida: mantem o digitado e nao altera o salvo
    const id = idDe(await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos: MARIANA }));
    const e = await a.pedir(`/clientes/${id}/editar`, { metodo: "POST", cookie: a.cookieA, campos: { nome: "Mariana S.", whatsapp: "abc" } });
    assert.equal(e.status, 400);
    const he = await texto(e);
    assert.ok(he.includes('value="Mariana S."') && he.includes('value="abc"') && he.includes("use só números"));
    assert.equal((await a.priv<{ nome: string }>("select nome from cliente where id = $1", [id]))[0].nome, "Mariana Souza");
  } finally { await a.banco.fechar(); }
});

test("editar: carrega o cadastro, grava mudancas (inclusive filhos) e audita criacao e edicao sem dados pessoais", async () => {
  const a = await montarApp();
  try {
    const id = idDe(await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos: { ...MARIANA, filho_nome_1: "Caio", filho_nasc_1: "2026-10-01" } }));
    const form = await texto(await a.pedir(`/clientes/${id}/editar`, { cookie: a.cookieA }));
    assert.ok(form.includes('value="Mariana Souza"') && form.includes('value="(11) 90000-0101"') && form.includes('value="2026-10-01"') && /<option value="gestante" selected>/.test(form));
    const r = await a.pedir(`/clientes/${id}/editar`, { metodo: "POST", cookie: a.cookieA, campos: { nome: "Mariana S. Souza", whatsapp: "(11) 98888-7777", tipo: "familia", email: "m@exemplo.test", filho_nome_1: "Caio", filho_nasc_1: "2026-10-01", filho_nome_2: "Duda", filho_nasc_2: "2024-03-15" } });
    assert.equal(r.status, 303);
    assert.equal(r.headers.get("location"), `/clientes/${id}?salvo=1`);
    const [c] = await a.priv<{ nome: string; whatsapp: string; tipo_ensaio: string; email: string }>("select nome, whatsapp, tipo_ensaio, email from cliente where id = $1", [id]);
    assert.deepEqual(c, { nome: "Mariana S. Souza", whatsapp: "5511988887777", tipo_ensaio: "familia", email: "m@exemplo.test" });
    const filhos = await a.priv<{ nome: string }>("select nome from cliente_filho where cliente_id = $1 order by ordem", [id]);
    assert.deepEqual(filhos.map((f) => f.nome), ["Caio", "Duda"]);
    // salvar sem mudar nao audita
    await a.pedir(`/clientes/${id}/editar`, { metodo: "POST", cookie: a.cookieA, campos: { nome: "Mariana S. Souza", whatsapp: "(11) 98888-7777", tipo: "familia", email: "m@exemplo.test", filho_nome_1: "Caio", filho_nasc_1: "2026-10-01", filho_nome_2: "Duda", filho_nasc_2: "2024-03-15" } });
    const aud = await a.priv<{ acao: string; usuario_id: string; estudio_id: string; entidade: string; entidade_id: string; detalhes: { campos?: string[] } }>(
      "select acao, usuario_id, estudio_id, entidade, entidade_id, detalhes from auditoria where acao like 'cliente_%' order by id");
    assert.equal(aud.length, 2);
    assert.deepEqual(aud.map((x) => x.acao), ["cliente_criado", "cliente_editado"]);
    for (const x of aud) assert.deepEqual([x.usuario_id, x.estudio_id, x.entidade, x.entidade_id], [a.usuarioA, a.estudioA, "cliente", id]);
    assert.deepEqual(aud[1].detalhes.campos, ["nome", "whatsapp", "email", "tipo_ensaio", "filhos"]);
    assert.ok(!JSON.stringify(aud).includes("Mariana") && !JSON.stringify(aud).includes("98888"), "auditoria sem dados pessoais");
    // mudar so as observacoes audita so elas
    await a.pedir(`/clientes/${id}/editar`, { metodo: "POST", cookie: a.cookieA, campos: { nome: "Mariana S. Souza", whatsapp: "(11) 98888-7777", tipo: "familia", email: "m@exemplo.test", obs: "novo", filho_nome_1: "Caio", filho_nasc_1: "2026-10-01", filho_nome_2: "Duda", filho_nasc_2: "2024-03-15" } });
    const ult = await a.priv<{ detalhes: { campos: string[] } }>("select detalhes from auditoria where acao = 'cliente_editado' order by id desc limit 1");
    assert.deepEqual(ult[0].detalhes.campos, ["observacoes"]);
  } finally { await a.banco.fechar(); }
});

test("seguranca das telas: HTML escapado, sem script/estilo inline, id invalido e 404, sem campos de saude", async () => {
  const a = await montarApp();
  try {
    const id = idDe(await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos: { nome: "<script>alert(1)</script> Ana", whatsapp: "11900000101", obs: '"><img src=x onerror=alert(1)>', filho_nome_1: "<b>Caio</b>" } }));
    for (const caminho of [`/clientes/${id}`, `/clientes/${id}/editar`, "/clientes", "/clientes?q=" + encodeURIComponent("<script>")]) {
      const h = await texto(await a.pedir(caminho, { cookie: a.cookieA }));
      assert.ok(!/<script|<img src=x|<b>Caio/i.test(h), caminho);
      assert.ok(!/<[^>]*\s(style|on[a-z]+)=/i.test(h), caminho + " inline");
    }
    assert.ok((await texto(await a.pedir(`/clientes/${id}`, { cookie: a.cookieA }))).includes("&lt;script&gt;alert(1)&lt;/script&gt; Ana"));
    assert.equal((await a.pedir("/clientes/nao-e-um-id", { cookie: a.cookieA })).status, 404);
    assert.equal((await a.pedir(`/clientes/${crypto.randomUUID()}`, { cookie: a.cookieA })).status, 404);
    assert.equal((await a.pedir("/clientes", { metodo: "POST", cookie: a.cookieA, campos: MARIANA })).status, 405);
    assert.equal((await a.pedir(`/clientes/${id}`, { metodo: "DELETE", cookie: a.cookieA })).status, 405);
    const form = await texto(await a.pedir("/clientes/novo", { cookie: a.cookieA }));
    assert.ok(!/gesta[cç]|parto|sa[uú]de\"|name="semanas|name="saude/i.test(form.replace(/Dados de saúde \(semanas de gestação, data prevista do parto\) ficam na seção sensível da ficha, com consentimento\. Não são pedidos aqui\./, "")), "cadastro sem campos de saude");
    const cols = await a.priv<{ column_name: string }>("select column_name from information_schema.columns where table_name in ('cliente', 'cliente_filho')");
    assert.ok(!cols.some((c) => /saude|gestacao|parto|semanas/i.test(c.column_name)), "tabelas sem colunas de saude");
  } finally { await a.banco.fechar(); }
});

// ---------- US-E1-02 item 4 e isolamento A x B ----------
test("US-E1-02 item 4: o estudio do registro novo e o da sessao; estudio_id do formulario e ignorado", async () => {
  const a = await montarApp();
  try {
    const campos = { ...MARIANA, estudio_id: a.estudioB, filho_nome_1: "Caio", filho_nasc_1: "2026-10-01" };
    const id = idDe(await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos }));
    const [c] = await a.priv<{ estudio_id: string }>("select estudio_id from cliente where id = $1", [id]);
    assert.equal(c.estudio_id, a.estudioA);
    assert.equal((await a.priv<{ estudio_id: string }>("select estudio_id from cliente_filho where cliente_id = $1", [id]))[0].estudio_id, a.estudioA);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from cliente where estudio_id = $1", [a.estudioB]))[0].n, 0);
    // pela tela de B o registro novo e de B
    const idB = idDe(await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieB, campos: { nome: "Cliente De B", whatsapp: "(21) 98888-7777", estudio_id: a.estudioA } }));
    assert.equal((await a.priv<{ estudio_id: string }>("select estudio_id from cliente where id = $1", [idB]))[0].estudio_id, a.estudioB);
    // no banco, sem informar estudio_id, o proprio banco atribui o da sessao
    const novo = await a.banco.comEstudio(a.estudioB, (tx) => tx.consultar<{ estudio_id: string }>("insert into cliente(nome, whatsapp) values ('Teste Banco', '5511900000101') returning estudio_id"));
    assert.equal(novo[0].estudio_id, a.estudioB);
  } finally { await a.banco.fechar(); }
});

test("isolamento A x B (telas): A nao ve, nao abre, nao edita e nao busca clientes de B", async () => {
  const a = await montarApp();
  try {
    const idA = idDe(await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos: { nome: "Cliente Da A", whatsapp: "(11) 90000-0101", filho_nome_1: "Filho A", filho_nasc_1: "2026-01-01" } }));
    const idB = idDe(await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieB, campos: { nome: "Cliente Da B", whatsapp: "(21) 98888-7777", obs: "segredo de B", filho_nome_1: "Filho B" } }));
    const listaA = await texto(await a.pedir("/clientes", { cookie: a.cookieA }));
    assert.ok(listaA.includes("Cliente Da A") && !listaA.includes("Cliente Da B") && listaA.includes("1 cliente"));
    const listaB = await texto(await a.pedir("/clientes", { cookie: a.cookieB }));
    assert.ok(listaB.includes("Cliente Da B") && !listaB.includes("Cliente Da A"));
    for (const q of ["Cliente Da B", "da b", "98888", "7777", "Cliente"]) {
      const h = await texto(await a.pedir("/clientes?q=" + encodeURIComponent(q), { cookie: a.cookieA }));
      assert.ok(!h.includes(`/clientes/${idB}`) && !h.includes("(21) 98888-7777"), `busca ${q}`);
    }
    // abrir por identificador direto
    for (const caminho of [`/clientes/${idB}`, `/clientes/${idB}/editar`]) {
      const r = await a.pedir(caminho, { cookie: a.cookieA });
      assert.equal(r.status, 404, caminho);
      const h = await texto(r);
      assert.ok(!h.includes("Cliente Da B") && !h.includes("segredo de B") && !h.includes("Filho B"));
    }
    // editar por identificador direto (inclusive com estudio_id de B no formulario)
    const e = await a.pedir(`/clientes/${idB}/editar`, { metodo: "POST", cookie: a.cookieA, campos: { nome: "Invadido", whatsapp: "(11) 90000-0101", estudio_id: a.estudioB } });
    assert.equal(e.status, 404);
    const linhaB = await a.priv<{ nome: string; estudio_id: string }>("select nome, estudio_id from cliente where id = $1", [idB]);
    assert.deepEqual(linhaB, [{ nome: "Cliente Da B", estudio_id: a.estudioB }]);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from auditoria where acao = 'cliente_editado'"))[0].n, 0);
    // e o contrario
    assert.equal((await a.pedir(`/clientes/${idA}`, { cookie: a.cookieB })).status, 404);
    assert.equal((await a.pedir(`/clientes/${idA}/editar`, { metodo: "POST", cookie: a.cookieB, campos: { nome: "Invadido", whatsapp: "(21) 98888-7777" } })).status, 404);
    assert.equal((await a.priv<{ nome: string }>("select nome from cliente where id = $1", [idA]))[0].nome, "Cliente Da A");
  } finally { await a.banco.fechar(); }
});

test("isolamento A x B (banco): A nao le, altera, apaga nem cria registros de B em cliente e cliente_filho", async () => {
  const a = await montarApp();
  try {
    const idB = idDe(await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieB, campos: { nome: "Cliente Da B", whatsapp: "(21) 98888-7777", filho_nome_1: "Filho B" } }));
    await a.pedir("/clientes/novo", { metodo: "POST", cookie: a.cookieA, campos: { nome: "Cliente Da A", whatsapp: "(11) 90000-0101", filho_nome_1: "Filho A" } });
    await a.banco.comEstudio(a.estudioA, async (tx) => {
      assert.deepEqual((await tx.consultar<{ nome: string }>("select nome from cliente")).map((c) => c.nome), ["Cliente Da A"], "lista");
      assert.equal((await tx.consultar("select * from cliente where id = $1", [idB])).length, 0, "ler por identificador");
      assert.equal((await tx.consultar("select * from cliente where estudio_id = $1", [a.estudioB])).length, 0);
      assert.deepEqual((await tx.consultar<{ nome: string }>("select nome from cliente_filho")).map((c) => c.nome), ["Filho A"]);
      assert.equal((await tx.consultar("select * from cliente_filho where cliente_id = $1", [idB])).length, 0);
      assert.equal((await tx.consultar("update cliente set nome = 'Invadido' where id = $1 returning 1", [idB])).length, 0, "alterar");
      assert.equal((await tx.consultar("update cliente_filho set nome = 'Invadido' where cliente_id = $1 returning 1", [idB])).length, 0);
      assert.equal((await tx.consultar("delete from cliente_filho where cliente_id = $1 returning 1", [idB])).length, 0, "apagar");
    });
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("delete from cliente where id = $1", [idB])), /permission denied/, "app nao tem DELETE em cliente");
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into cliente(estudio_id, nome, whatsapp) values ($1, 'Plantado', '5511900000101')", [a.estudioB])), /row-level security/, "criar em B");
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into cliente_filho(estudio_id, cliente_id, nome) values ($1, $2, 'Plantado')", [a.estudioB, idB])), /row-level security/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into cliente_filho(cliente_id, nome) values ($1, 'Plantado')", [idB])), /foreign key|row-level security/, "filho de A apontando para cliente de B");
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("update cliente set estudio_id = $1 where nome = 'Cliente Da A'", [a.estudioB])), /row-level security/, "mover para B");
    assert.deepEqual((await a.priv<{ nome: string }>("select nome from cliente where id = $1", [idB])).map((c) => c.nome), ["Cliente Da B"]);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from cliente_filho where estudio_id = $1", [a.estudioB]))[0].n, 1);
    await a.banco.semEstudio(async (tx) => {
      assert.equal((await tx.consultar("select * from cliente")).length, 0);
      assert.equal((await tx.consultar("select * from cliente_filho")).length, 0);
    });
  } finally { await a.banco.fechar(); }
});

test("esquema: cliente e cliente_filho passam no meta-teste (estudio_id NOT NULL, RLS forcada, politica)", async () => {
  const a = await montarApp();
  try {
    assert.deepEqual(await auditarEsquema(a.banco), []);
    const t = await a.priv<{ tabela: string }>("select relname as tabela from pg_class where relname in ('cliente', 'cliente_filho') and relforcerowsecurity and relrowsecurity order by 1");
    assert.deepEqual(t.map((x) => x.tabela), ["cliente", "cliente_filho"]);
    const n = await a.priv<{ attnotnull: boolean }>("select attnotnull from pg_attribute where attrelid = 'cliente'::regclass and attname = 'estudio_id'");
    assert.equal(n[0].attnotnull, true);
  } finally { await a.banco.fechar(); }
});
