// US-E1-03 (TSK-0021): configuracao do estudio e modelos de mensagem. Dados 100% ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { auditarEsquema } from "../src/nucleo/banco-esquema.ts";
import { MODELOS_PADRAO, renderizarModelo, validarModelo, variaveisUsadas } from "../src/nucleo/modelos-mensagem.ts";
import { formatarWhatsapp, normalizarWhatsapp } from "../src/nucleo/validacao.ts";

const VALIDO = {
  nome: "Estudio Luz Nova", whatsapp: "(11) 90000-0101", endereco: "Rua Ficticia, 123\nSao Paulo - SP",
  modelo_confirmar: "Oi {nome_cliente}! Ensaio em {data} as {hora} no {local}.", modelo_lembrar: "Lembrete, {nome_cliente}: {data}, {hora}. {nome_estudio}",
};
const corpoDe = async (r: Response) => await r.text();

// ---------- modelos: variaveis e renderizacao so texto ----------
test("modelos: variaveis conhecidas sao validas; desconhecida, chave solta e vazio sao recusados", () => {
  assert.deepEqual(variaveisUsadas("Oi {nome_cliente}, {data} {data}"), ["nome_cliente", "data"]);
  assert.ok(validarModelo(MODELOS_PADRAO.confirmar, "confirmar").ok);
  assert.ok(validarModelo(MODELOS_PADRAO.lembrar, "lembrar").ok);
  const r = validarModelo("Oi {nome} e {senha}", "confirmar");
  assert.ok(!r.ok && /variável desconhecida \{nome\}, \{senha\}/.test(r.erro), JSON.stringify(r));
  assert.ok(!validarModelo("Oi {nome_cliente", "confirmar").ok);
  assert.ok(!validarModelo("   ", "lembrar").ok);
  assert.ok(!validarModelo("x".repeat(1001), "lembrar").ok);
  assert.ok(!validarModelo("a\u0000b", "lembrar").ok, "caractere de controle");
});

test("modelos: renderizar troca em uma passada, mantem e lista variavel sem dado, nunca interpreta HTML", () => {
  const r = renderizarModelo("Oi {nome_cliente}, {data} {hora} {local}", { nome_cliente: "Ana {data}", data: "07/12/2026", hora: "09:00" });
  assert.equal(r.texto, "Oi Ana {data}, 07/12/2026 09:00 {local}", "valor com {data} nao e expandido de novo");
  assert.deepEqual(r.faltando, ["local"]);
  const h = renderizarModelo("<img src=x onerror=alert(1)> {nome_cliente}", { nome_cliente: "<script>x</script>" });
  assert.equal(h.texto, "<img src=x onerror=alert(1)> <script>x</script>", "texto puro, sem alteracao nem execucao");
  assert.deepEqual(renderizarModelo("{nome_cliente}", { nome_cliente: "  " }).faltando, ["nome_cliente"]);
  assert.deepEqual(renderizarModelo("{inexistente}", {}).faltando, []);
});

test("WhatsApp: formatos validos viram 55+digitos; invalidos tem mensagem em texto", () => {
  for (const ok of ["(11) 90000-0101", "11900000101", "+55 11 90000-0101", "5511900000101", "(11) 3000-0101"]) {
    const r = normalizarWhatsapp(ok);
    assert.ok(r.ok, ok);
  }
  assert.deepEqual(normalizarWhatsapp("(11) 90000-0101"), { ok: true, valor: "5511900000101" });
  assert.equal(formatarWhatsapp("5511900000101"), "(11) 90000-0101");
  for (const ruim of ["", "abc", "(11) 9000-01", "119000001011", "(00) 90000-0101", "(11) 80000-0101", "11 90000-0101 ramal 2"]) {
    const r = normalizarWhatsapp(ruim);
    assert.ok(!r.ok && /WhatsApp:/.test(r.erro), ruim);
  }
});

// ---------- telas protegidas ----------
test("configuracao: exige login (GET e POST sem sessao nao mostram nem gravam nada)", async () => {
  const a = await montarApp();
  try {
    const g = await a.pedir("/configuracoes");
    assert.equal(g.status, 303);
    assert.equal(g.headers.get("location"), "/entrar");
    const p = await a.pedir("/configuracoes", { metodo: "POST", campos: VALIDO });
    assert.equal(p.status, 303);
    assert.equal(p.headers.get("location"), "/entrar");
    const f = await a.pedir("/configuracoes", { cookie: "sessao=" + "x".repeat(43) });
    assert.equal(f.status, 303, "token forjado");
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from config_estudio"))[0].n, 0);
    assert.equal((await a.priv<{ nome: string }>("select nome from estudio where id = $1", [a.estudioA]))[0].nome, "Estudio Ficticio A");
  } finally { await a.banco.fechar(); }
});

test("configuracao: tela mostra campos, modelos padrao, variaveis e nao tem logo nem cores", async () => {
  const a = await montarApp();
  try {
    const r = await a.pedir("/configuracoes", { cookie: a.cookieA });
    assert.equal(r.status, 200);
    const h = await corpoDe(r);
    for (const id of ['name="nome"', 'name="whatsapp"', 'name="endereco"', 'name="modelo_confirmar"', 'name="modelo_lembrar"']) assert.ok(h.includes(id), id);
    assert.ok(h.includes("value=\"Estudio Ficticio A\""));
    assert.ok(h.includes("{nome_cliente}") && h.includes("{data}") && h.includes("{hora}"));
    assert.ok(h.includes("Olá, Mariana Souza!"), "previa com dados ficticios");
    assert.ok(!/type="color"|type="file"|name="logo|name="cor/i.test(h), "sem logo/cores");
    assert.ok(!/<script|\sstyle=|\sonclick=/i.test(h), "sem script nem estilo inline");
    assert.match(r.headers.get("content-security-policy") ?? "", /script-src 'self'/);
    assert.ok(h.includes('href="/configuracoes"'), "item no menu");
  } finally { await a.banco.fechar(); }
});

test("configuracao: salva nome, WhatsApp, endereco e modelos; mostra de novo; audita so os nomes dos campos", async () => {
  const a = await montarApp();
  try {
    const r = await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: VALIDO });
    assert.equal(r.status, 303);
    assert.equal(r.headers.get("location"), "/configuracoes?salvo=1");
    const h = await corpoDe(await a.pedir("/configuracoes?salvo=1", { cookie: a.cookieA }));
    assert.ok(h.includes("Salvo com sucesso."));
    assert.ok(h.includes('value="Estudio Luz Nova"') && h.includes('value="(11) 90000-0101"'));
    assert.ok(h.includes("Rua Ficticia, 123\nSao Paulo - SP"));
    assert.ok(h.includes("Oi {nome_cliente}! Ensaio em {data} as {hora} no {local}."));
    const [c] = await a.priv<{ whatsapp: string; endereco: string }>("select whatsapp, endereco from config_estudio where estudio_id = $1", [a.estudioA]);
    assert.equal(c.whatsapp, "5511900000101");
    assert.equal((await a.priv<{ nome: string }>("select nome from estudio where id = $1", [a.estudioA]))[0].nome, "Estudio Luz Nova");
    const aud = await a.priv<{ usuario_id: string; entidade_id: string; detalhes: { campos: string[] } }>(
      "select usuario_id, entidade_id, detalhes from auditoria where acao = 'config_estudio_alterada' and estudio_id = $1", [a.estudioA]);
    assert.equal(aud.length, 1);
    assert.equal(aud[0].usuario_id, a.usuarioA);
    assert.deepEqual(aud[0].detalhes.campos, ["nome", "whatsapp", "endereco", "modelo_confirmar", "modelo_lembrar"]);
    assert.ok(!JSON.stringify(aud[0].detalhes).includes("Rua Ficticia"), "auditoria sem o conteudo digitado");
    // salvar de novo sem mudar nada nao gera auditoria
    await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: VALIDO });
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from auditoria where acao = 'config_estudio_alterada'"))[0].n, 1);
    // editar so um campo audita so ele
    await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: { ...VALIDO, endereco: "" } });
    const ult = await a.priv<{ detalhes: { campos: string[] } }>("select detalhes from auditoria where acao = 'config_estudio_alterada' order by id desc limit 1");
    assert.deepEqual(ult[0].detalhes.campos, ["endereco"]);
  } finally { await a.banco.fechar(); }
});

test("configuracao: erros em texto, valores digitados mantidos, nada gravado nem auditado", async () => {
  const a = await montarApp();
  try {
    const r = await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: {
      ...VALIDO, nome: "  ", whatsapp: "(11) 9000-01", modelo_confirmar: "Oi {apelido}!", modelo_lembrar: "" } });
    assert.equal(r.status, 400);
    const h = await corpoDe(r);
    assert.ok(h.includes("Corrija 4 campos"));
    assert.ok(h.includes("Nome do estúdio: informe o nome."));
    assert.ok(h.includes("WhatsApp do estúdio: o número está incompleto"));
    assert.ok(h.includes("variável desconhecida {apelido}"));
    assert.ok(h.includes("escreva a mensagem"));
    assert.ok(h.includes('value="(11) 9000-01"') && h.includes("Oi {apelido}!"), "o que foi digitado fica");
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from config_estudio"))[0].n, 0);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from auditoria where acao = 'config_estudio_alterada'"))[0].n, 0);
  } finally { await a.banco.fechar(); }
});

test("configuracao: modelo com HTML/JS e salvo como texto e sempre escapado na tela", async () => {
  const a = await montarApp();
  try {
    const mal = '<script>alert("x")</script> <img src=x onerror=alert(1)> {nome_cliente}';
    await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: { ...VALIDO, modelo_confirmar: mal, nome: "<b>Estudio</b>" } });
    const h = await corpoDe(await a.pedir("/configuracoes", { cookie: a.cookieA }));
    assert.ok(!h.includes("<script>alert") && !h.includes("<img src=x") && !h.includes("<b>Estudio</b>"), "nada sem escape");
    assert.ok(h.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
    assert.ok(h.includes("&lt;img src=x onerror=alert(1)&gt; Mariana Souza"), "previa mostra o texto, nao executa");
  } finally { await a.banco.fechar(); }
});

test("configuracao: POST exige Origin/Referer de 127.0.0.1 (outro site e recusado e nada e gravado)", async () => {
  const a = await montarApp();
  try {
    for (const origin of [null, "https://evil.example.com", "null"]) {
      const r = await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: VALIDO, origin });
      assert.equal(r.status, 403, String(origin));
    }
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from config_estudio"))[0].n, 0);
    assert.equal((await a.pedir("/configuracoes", { metodo: "PUT", cookie: a.cookieA })).status, 405);
    const r = await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: VALIDO, tipo: "text/plain" });
    assert.equal(r.status, 400, "so formulario");
  } finally { await a.banco.fechar(); }
});

// ---------- isolamento A x B ----------
test("isolamento: o estudio vem so da sessao; estudio_id enviado no formulario e ignorado; A nao altera B", async () => {
  const a = await montarApp();
  try {
    await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: { ...VALIDO, estudio_id: a.estudioB, nome: "Nome Novo de A" } });
    assert.equal((await a.priv<{ nome: string }>("select nome from estudio where id = $1", [a.estudioB]))[0].nome, "Estudio Ficticio B");
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from config_estudio where estudio_id = $1", [a.estudioB]))[0].n, 0);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from modelo_mensagem where estudio_id = $1", [a.estudioA]))[0].n, 2);
    // B grava a sua e as telas nao se misturam
    await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieB, campos: { ...VALIDO, nome: "Nome Novo de B", whatsapp: "(21) 98888-7777", endereco: "Av. B, 9", modelo_confirmar: "Texto B {nome_cliente}" } });
    const hA = await corpoDe(await a.pedir("/configuracoes", { cookie: a.cookieA }));
    const hB = await corpoDe(await a.pedir("/configuracoes", { cookie: a.cookieB }));
    assert.ok(hA.includes("Nome Novo de A") && !hA.includes("Nome Novo de B") && !hA.includes("Av. B") && !hA.includes("Texto B") && !hA.includes("98888-7777"));
    assert.ok(hB.includes("Nome Novo de B") && !hB.includes("Nome Novo de A") && !hB.includes("Rua Ficticia") && hB.includes("Texto B"));
    // auditoria de cada um fica no proprio estudio
    const aud = await a.priv<{ estudio_id: string; usuario_id: string }>("select estudio_id, usuario_id from auditoria where acao = 'config_estudio_alterada' order by id");
    assert.deepEqual(aud.map((x) => [x.estudio_id, x.usuario_id]), [[a.estudioA, a.usuarioA], [a.estudioB, a.usuarioB]]);
  } finally { await a.banco.fechar(); }
});

test("isolamento no banco: A nao ve, nao edita, nao apaga e nao cria linhas de B (config_estudio e modelo_mensagem)", async () => {
  const a = await montarApp();
  try {
    await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieB, campos: { ...VALIDO, endereco: "Endereco B" } });
    await a.pedir("/configuracoes", { metodo: "POST", cookie: a.cookieA, campos: { ...VALIDO, endereco: "Endereco A" } });
    await a.banco.comEstudio(a.estudioA, async (tx) => {
      const c = await tx.consultar<{ estudio_id: string }>("select estudio_id from config_estudio");
      assert.deepEqual(c.map((x) => x.estudio_id), [a.estudioA]);
      assert.equal((await tx.consultar("select * from config_estudio where estudio_id = $1", [a.estudioB])).length, 0, "ler por identificador direto");
      assert.equal((await tx.consultar("select * from modelo_mensagem where estudio_id = $1", [a.estudioB])).length, 0);
      assert.equal((await tx.consultar("select * from estudio where id = $1", [a.estudioB])).length, 0);
      assert.equal((await tx.consultar("update config_estudio set endereco = 'invadido' where estudio_id = $1 returning 1", [a.estudioB])).length, 0, "alterar");
      assert.equal((await tx.consultar("update modelo_mensagem set texto = 'invadido' where estudio_id = $1 returning 1", [a.estudioB])).length, 0);
      assert.equal((await tx.consultar("update estudio set nome = 'invadido' where id = $1 returning 1", [a.estudioB])).length, 0);
    });
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into config_estudio(estudio_id, endereco) values ($1, 'x')", [a.estudioB])), /row-level security/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into modelo_mensagem(estudio_id, tipo, texto) values ($1, 'lembrar', 'x')", [a.estudioB])), /row-level security/);
    assert.equal((await a.priv<{ endereco: string }>("select endereco from config_estudio where estudio_id = $1", [a.estudioB]))[0].endereco, "Endereco B");
    // sem estudio (login) nada aparece
    await a.banco.semEstudio(async (tx) => {
      assert.equal((await tx.consultar("select * from config_estudio")).length, 0);
      assert.equal((await tx.consultar("select * from modelo_mensagem")).length, 0);
    });
  } finally { await a.banco.fechar(); }
});

test("esquema: novas tabelas de configuracao passam no meta-teste (estudio_id NOT NULL, RLS forcada, politica)", async () => {
  const a = await montarApp();
  try {
    assert.deepEqual(await auditarEsquema(a.banco), []);
    const t = await a.priv<{ tabela: string }>("select relname as tabela from pg_class where relname in ('config_estudio', 'modelo_mensagem') and relforcerowsecurity order by 1");
    assert.deepEqual(t.map((x) => x.tabela), ["config_estudio", "modelo_mensagem"]);
  } finally { await a.banco.fechar(); }
});
