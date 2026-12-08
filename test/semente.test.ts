// F1-E1-19 (TSK-0030): semente de dados ficticios (T6). Banco em memoria; senhas com poucas iteracoes so no teste.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { Autenticacao } from "../src/nucleo/autenticacao.ts";
import { EMAIL_SEMENTE_A, EMAIL_SEMENTE_B, SENHA_SEMENTE_A, nomeFicticio, semear, zapFicticio } from "../src/nucleo/semente.ts";
import { auditarEsquema } from "../src/nucleo/banco-esquema.ts";

async function novoBanco() {
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  return banco;
}
const priv = <T>(b: BancoPGlite, sql: string, p: unknown[] = []) => b.transacaoPrivilegiada((tx) => tx.consultar<T>(sql, p));

test("semente: 2 estudios, 500 clientes no A, ensaios; tudo marcado como ficticio; sem CPF; sem conflito de horario", async () => {
  const b = await novoBanco();
  try {
    const r = await semear(b, "2026-12-07", 1000);
    assert.equal(r.tipo, "ok");
    if (r.tipo !== "ok") return;
    assert.equal(r.contagens.estudios, 2);
    assert.equal(r.contagens.usuarios, 2);
    assert.equal(r.contagens.clientes_a, 500);
    assert.ok(r.contagens.clientes_b > 0 && r.contagens.clientes_b < 50);
    assert.equal(r.contagens.ensaios_a, 200);
    assert.ok(r.contagens.ensaios_b > 0);
    assert.equal(r.contagens.nao_ficticios, 0);
    assert.deepEqual(await priv(b, "select (select count(*)::int from estudio where not ficticio) as e, (select count(*)::int from usuario where not ficticio) as u, (select count(*)::int from cliente where not ficticio) as c, (select count(*)::int from ensaio where not ficticio) as n"), [{ e: 0, u: 0, c: 0, n: 0 }]);
    // nomes claramente ficticios, unicos; telefones e e-mails de exemplo; nenhum CPF (nenhuma coluna de CPF)
    const nomes = await priv<{ nome: string; email: string; whatsapp: string }>(b, "select c.nome, c.email, c.whatsapp from cliente c join estudio e on e.id = c.estudio_id where e.nome = 'Estudio Ficticio A'");
    assert.equal(new Set(nomes.map((n) => n.nome)).size, nomes.length);
    assert.ok(nomes.every((n) => /^[A-Za-z]+ (Exemplo|Ficticia|Modelo|Teste|Amostra) \d{3}$/.test(n.nome) && n.email.endsWith("@exemplo.test") && /^55119\d{8}$/.test(n.whatsapp)));
    assert.equal((await priv(b, "select 1 from information_schema.columns where table_schema = 'public' and column_name ilike '%cpf%'")).length, 0);
    assert.equal(nomeFicticio(0), "Ana Exemplo 001");
    assert.equal(zapFicticio(0), "5511990000001");
    // nenhum ensaio ativo se sobrepoe a outro no mesmo estudio
    const sobrepostos = await priv<{ n: number }>(b, "select count(*)::int as n from ensaio x join ensaio y on x.estudio_id = y.estudio_id and x.id < y.id and x.inicio < y.fim and x.fim > y.inicio");
    assert.equal(sobrepostos[0].n, 0);
    // cada ensaio tem historico de status; o ultimo bate com o status atual
    const incons = await priv<{ n: number }>(b, "select count(*)::int as n from ensaio e where (select h.status from ensaio_status_historico h where h.ensaio_id = e.id order by h.id desc limit 1) <> e.status");
    assert.equal(incons[0].n, 0);
    assert.deepEqual(await auditarEsquema(b), []);
  } finally { await b.fechar(); }
});

test("semente: login funciona, isolamento A x B nas telas de dados e idempotencia", async () => {
  const b = await novoBanco();
  try {
    await semear(b, "2026-12-07", 1000);
    const auth = new Autenticacao(b, { iteracoes: 1000 });
    const a = await auth.login(EMAIL_SEMENTE_A, SENHA_SEMENTE_A);
    assert.ok(a.ok);
    assert.ok((await auth.login(EMAIL_SEMENTE_B, "senha-errada-123")).ok === false);
    const [estA] = await priv<{ id: string }>(b, "select id from estudio where nome = 'Estudio Ficticio A'");
    const [estB] = await priv<{ id: string }>(b, "select id from estudio where nome = 'Estudio Ficticio B'");
    await b.comEstudio(estA.id, async (tx) => {
      assert.equal((await tx.consultar<{ n: number }>("select count(*)::int as n from cliente"))[0].n, 500);
      assert.equal((await tx.consultar("select * from cliente where estudio_id = $1", [estB.id])).length, 0);
      assert.equal((await tx.consultar("select * from ensaio where estudio_id = $1", [estB.id])).length, 0);
    });
    await b.comEstudio(estB.id, async (tx) => {
      assert.ok((await tx.consultar<{ n: number }>("select count(*)::int as n from cliente"))[0].n < 50);
      assert.equal((await tx.consultar("select * from cliente where estudio_id = $1", [estA.id])).length, 0);
    });
    // segunda execucao: nada muda
    const antes = await priv<{ c: number; e: number }>(b, "select (select count(*)::int from cliente) as c, (select count(*)::int from ensaio) as e");
    assert.equal((await semear(b, "2026-12-07", 1000)).tipo, "ja_semeado");
    assert.deepEqual(await priv(b, "select (select count(*)::int from cliente) as c, (select count(*)::int from ensaio) as e"), antes);
  } finally { await b.fechar(); }
});

test("semente: RECUSA rodar se houver dado real (nao marcado como ficticio), sem criar nada", async () => {
  const b = await novoBanco();
  try {
    const auth = new Autenticacao(b, { iteracoes: 1000 });
    const est = await auth.criarEstudio("Estudio Real de Teste");
    const r = await semear(b, "2026-12-07", 1000);
    assert.equal(r.tipo, "recusada");
    if (r.tipo === "recusada") assert.ok(r.motivo.includes("NAO marcados como ficticios") && r.motivo.includes("estudio: 1"));
    assert.equal((await priv<{ n: number }>(b, "select count(*)::int as n from estudio"))[0].n, 1);
    assert.equal((await priv<{ n: number }>(b, "select count(*)::int as n from cliente"))[0].n, 0);
    // dado criado pelas telas/servico fica nao ficticio por padrao; cliente real tambem barra
    await b.comEstudio(est, (tx) => tx.executar("insert into cliente(nome, whatsapp) values ('Pessoa Real', '5511900000999')", []));
    const r2 = await semear(b, "2026-12-07", 1000);
    assert.equal(r2.tipo, "recusada");
    if (r2.tipo === "recusada") assert.ok(r2.motivo.includes("cliente: 1"));
  } finally { await b.fechar(); }
});

test("semente: banco com semente + dado real depois tambem e recusado (ex.: cliente criado por tela)", async () => {
  const b = await novoBanco();
  try {
    await semear(b, "2026-12-07", 1000);
    const [estA] = await priv<{ id: string }>(b, "select id from estudio where nome = 'Estudio Ficticio A'");
    await b.comEstudio(estA.id, (tx) => tx.executar("insert into cliente(nome, whatsapp) values ('Pessoa Real', '5511900000999')", []));
    const r = await semear(b, "2026-12-07", 1000);
    assert.equal(r.tipo, "recusada");
  } finally { await b.fechar(); }
});
