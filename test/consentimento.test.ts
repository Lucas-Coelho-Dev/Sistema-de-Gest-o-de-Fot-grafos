// US-E1-05 (TSK-0023): dados de saude (so na ficha) e consentimentos com historico imutavel. Dados ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { montarApp } from "./ajuda-app.ts";
import { auditarEsquema } from "../src/nucleo/banco-esquema.ts";
import { TERMO_PADRAO, validarConsentimento } from "../src/nucleo/consentimentos.ts";
import { validarSaude } from "../src/nucleo/saude.ts";

const HOJE = new Date("2026-12-07T12:00:00Z");
const texto = (r: Response) => r.text();
const idDe = (r: Response) => /^\/clientes\/([0-9a-f-]{36})\?salvo=1$/.exec(r.headers.get("location") ?? "")?.[1] ?? "";
const SAUDE = { semanas: "32", parto: "2027-01-14", obs_saude: "Pressao alta controlada SEGREDO-SAUDE" };

type App = Awaited<ReturnType<typeof montarApp>>;
async function novaCliente(a: App, cookie: string, nome = "Mariana Souza", zap = "(11) 90000-0101"): Promise<string> {
  return idDe(await a.pedir("/clientes/novo", { metodo: "POST", cookie, campos: { nome, whatsapp: zap, tipo: "gestante" } }));
}

// ---------- validacao ----------
test("saude: tudo opcional; semanas 1 a 45; data prevista do parto valida; observacoes limitadas", () => {
  assert.deepEqual(validarSaude({}, HOJE), { ok: true, valor: { semanas_gestacao: null, data_prevista_parto: null, observacoes_saude: null } });
  const v = validarSaude({ semanas: "32", parto: "14/01/2027", obs_saude: " ok " }, HOJE);
  assert.deepEqual(v.ok && v.valor, { semanas_gestacao: 32, data_prevista_parto: "2027-01-14", observacoes_saude: "ok" });
  for (const s of ["0", "46", "abc", "3.5", "-2", "100"]) assert.ok(!validarSaude({ semanas: s }, HOJE).ok, s);
  for (const p of ["31/02/2027", "2027-13-01", "amanha", "2030-01-01", "2020-01-01"]) assert.ok(!validarSaude({ parto: p }, HOJE).ok, p);
  assert.ok(!validarSaude({ obs_saude: "x".repeat(1001) }, HOJE).ok);
  assert.ok(!validarSaude({ obs_saude: "a\u0007b" }, HOJE).ok);
});

test("consentimento: as duas finalidades exigem escolha explicita e o termo nao pode ficar vazio", () => {
  assert.ok(validarConsentimento({ fa: "sim", fb: "nao", termo: "Texto" }).ok);
  const v = validarConsentimento({ fa: "", fb: "talvez", termo: "  " });
  assert.ok(!v.ok);
  assert.deepEqual(Object.keys(v.ok ? {} : v.erros).sort(), ["fa", "fb", "termo"]);
});

// ---------- telas: login e origem ----------
test("telas de saude e consentimentos exigem login e POST exige origem", async () => {
  const a = await montarApp();
  try {
    const id = await novaCliente(a, a.cookieA);
    for (const p of ["saude", "consentimentos"]) {
      assert.equal((await a.pedir(`/clientes/${id}/${p}`)).headers.get("location"), "/entrar", p);
      assert.equal((await a.pedir(`/clientes/${id}/${p}`, { metodo: "POST", campos: SAUDE })).headers.get("location"), "/entrar", p);
      for (const origin of [null, "https://evil.example.com"]) assert.equal((await a.pedir(`/clientes/${id}/${p}`, { metodo: "POST", cookie: a.cookieA, campos: SAUDE, origin })).status, 403);
      assert.equal((await a.pedir(`/clientes/${id}/${p}`, { metodo: "DELETE", cookie: a.cookieA })).status, 405);
    }
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from cliente_saude"))[0].n, 0);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from consentimento_registro"))[0].n, 0);
  } finally { await a.banco.fechar(); }
});

// ---------- criterio 1: saude separada e so na ficha ----------
test("criterio 1: saude fica em secao propria, so na ficha; nenhuma outra tela a exibe", async () => {
  const a = await montarApp();
  try {
    const id = await novaCliente(a, a.cookieA);
    const antes = await texto(await a.pedir(`/clientes/${id}`, { cookie: a.cookieA }));
    assert.ok(antes.includes("Dados sensíveis") && antes.includes("Dado sensível") && antes.includes("Sem registro."));
    const form = await texto(await a.pedir(`/clientes/${id}/saude`, { cookie: a.cookieA }));
    assert.ok(form.includes("Semanas de gestação") && form.includes("Data prevista do parto") && form.includes("Observações de saúde"));
    const r = await a.pedir(`/clientes/${id}/saude`, { metodo: "POST", cookie: a.cookieA, campos: SAUDE });
    assert.equal(r.status, 303);
    assert.equal(r.headers.get("location"), `/clientes/${id}?salvo=1`);
    const ficha = await texto(await a.pedir(`/clientes/${id}`, { cookie: a.cookieA }));
    for (const t of ["32 semanas", "14/01/2027", "SEGREDO-SAUDE"]) assert.ok(ficha.includes(t), t);
    // formulario de edicao carrega o salvo
    const f2 = await texto(await a.pedir(`/clientes/${id}/saude`, { cookie: a.cookieA }));
    assert.ok(f2.includes('value="32"') && f2.includes('value="2027-01-14"') && f2.includes("SEGREDO-SAUDE"));
    // nenhuma outra tela mostra os campos de saude
    for (const c of ["/clientes", "/clientes?q=mariana", `/clientes/${id}/editar`, `/clientes/${id}/consentimentos`, "/clientes/novo", "/inicio", "/configuracoes"]) {
      const h = await texto(await a.pedir(c, { cookie: a.cookieA }));
      assert.ok(!/SEGREDO-SAUDE|32 semanas|14\/01\/2027|2027-01-14/.test(h), c);
    }
    // so um modulo toca na tabela de saude
    const raiz = join(import.meta.dirname, "..", "src");
    const arquivos: string[] = [];
    const varrer = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) varrer(p); else if (p.endsWith(".ts")) arquivos.push(p); } };
    varrer(raiz);
    const usam = arquivos.filter((p) => /cliente_saude/.test(readFileSync(p, "utf8"))).map((p) => p.split(/[\\/]/).pop());
    assert.deepEqual(usam, ["saude.ts"]);
    // erros em texto preservando o digitado; nada gravado
    const e = await a.pedir(`/clientes/${id}/saude`, { metodo: "POST", cookie: a.cookieA, campos: { semanas: "99", parto: "31/02/2027", obs_saude: "texto que fica" } });
    assert.equal(e.status, 400);
    const he = await texto(e);
    assert.ok(he.includes("Semanas de gestação: digite um número") && he.includes("Data prevista do parto: digite uma data válida") && he.includes('value="99"') && he.includes("texto que fica"));
    assert.equal((await a.priv<{ semanas_gestacao: number }>("select semanas_gestacao from cliente_saude where cliente_id = $1", [id]))[0].semanas_gestacao, 32);
  } finally { await a.banco.fechar(); }
});

test("saude: auditoria registra so os nomes dos campos, nunca o conteudo", async () => {
  const a = await montarApp();
  try {
    const id = await novaCliente(a, a.cookieA);
    await a.pedir(`/clientes/${id}/saude`, { metodo: "POST", cookie: a.cookieA, campos: SAUDE });
    await a.pedir(`/clientes/${id}/saude`, { metodo: "POST", cookie: a.cookieA, campos: SAUDE }); // sem mudanca: nao audita
    await a.pedir(`/clientes/${id}/saude`, { metodo: "POST", cookie: a.cookieA, campos: { ...SAUDE, semanas: "33" } });
    const aud = await a.priv<{ acao: string; detalhes: { campos: string[] }; usuario_id: string; estudio_id: string; entidade_id: string }>(
      "select acao, detalhes, usuario_id, estudio_id, entidade_id from auditoria where acao = 'saude_cliente_alterada' order by id");
    assert.equal(aud.length, 2);
    assert.deepEqual(aud[0].detalhes.campos, ["semanas_gestacao", "data_prevista_parto", "observacoes_saude"]);
    assert.deepEqual(aud[1].detalhes.campos, ["semanas_gestacao"]);
    for (const x of aud) assert.deepEqual([x.usuario_id, x.estudio_id, x.entidade_id], [a.usuarioA, a.estudioA, id]);
    const todas = JSON.stringify(await a.priv("select acao, entidade, entidade_id, detalhes from auditoria"));
    assert.ok(!/SEGREDO-SAUDE|2027-01-14|Pressao|"3[23]"|:3[23]\b/.test(todas), "auditoria sem conteudo sensivel");
  } finally { await a.banco.fechar(); }
});

// ---------- criterios 2 a 5: consentimentos ----------
test("criterios 2 e 3: duas finalidades; (b) nasce 'nao autorizado'; registro mostra o que, quando, termo e quem", async () => {
  const a = await montarApp();
  try {
    const id = await novaCliente(a, a.cookieA);
    const ficha0 = await texto(await a.pedir(`/clientes/${id}`, { cookie: a.cookieA }));
    assert.ok(ficha0.includes("Realizar o ensaio e entregar as fotos") && ficha0.includes("Usar imagens em portfólio e redes sociais"));
    assert.equal((ficha0.match(/Não autorizado/g) ?? []).length >= 2, true, "ambas nao autorizadas por padrao");
    assert.ok(!/<\/span> Autorizado<\/span>/.test(ficha0), "nenhuma autorizacao por padrao");
    const tela0 = await texto(await a.pedir(`/clientes/${id}/consentimentos`, { cookie: a.cookieA }));
    assert.ok(/id="b2" type="radio" name="fb" value="nao" checked/.test(tela0), "(b) marcado como nao autorizado");
    assert.ok(!/id="b1" type="radio" name="fb" value="sim" checked/.test(tela0));
    assert.ok(tela0.includes(TERMO_PADRAO.slice(0, 40)) && tela0.includes("v1 (provisória)"));
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from consentimento_registro"))[0].n, 0);
    // autoriza so (a)
    const r = await a.pedir(`/clientes/${id}/consentimentos`, { metodo: "POST", cookie: a.cookieA, campos: { fa: "sim", fb: "nao", termo: TERMO_PADRAO } });
    assert.equal(r.status, 303);
    const [reg] = await a.priv<{ autoriza_ensaio: boolean; autoriza_imagem: boolean; termo_versao: number; registrado_por: string; estudio_id: string; criado_em: Date }>("select * from consentimento_registro");
    assert.deepEqual([reg.autoriza_ensaio, reg.autoriza_imagem, reg.termo_versao, reg.registrado_por, reg.estudio_id], [true, false, 1, a.usuarioA, a.estudioA]);
    const ficha = await texto(await a.pedir(`/clientes/${id}`, { cookie: a.cookieA }));
    assert.ok(ficha.includes("Autorizado") && ficha.includes("termo v1"));
    const hist = await texto(await a.pedir(`/clientes/${id}/consentimentos`, { cookie: a.cookieA }));
    assert.ok(hist.includes("A) Autorizado · B) Não autorizado") && hist.includes("Termo v1 · registrado por Ana Teste"));
    assert.ok(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/.test(hist), "data e hora em pt-BR");
    // escolha ausente ou invalida: erro, nada gravado
    const e = await a.pedir(`/clientes/${id}/consentimentos`, { metodo: "POST", cookie: a.cookieA, campos: { fa: "sim", termo: "x" } });
    assert.equal(e.status, 400);
    assert.ok((await texto(e)).includes("Finalidade B: escolha Autorizado ou Não autorizado."));
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from consentimento_registro"))[0].n, 1);
  } finally { await a.banco.fechar(); }
});

test("criterio 4: alterar ou revogar cria novo registro; o anterior permanece e o historico e imutavel", async () => {
  const a = await montarApp();
  try {
    const id = await novaCliente(a, a.cookieA);
    const enviar = (fa: string, fb: string, termo = TERMO_PADRAO) => a.pedir(`/clientes/${id}/consentimentos`, { metodo: "POST", cookie: a.cookieA, campos: { fa, fb, termo } });
    await enviar("sim", "nao");
    await enviar("sim", "nao"); // igual: nao cria registro
    await enviar("sim", "sim"); // autoriza (b)
    await enviar("sim", "nao"); // revoga (b)
    const reg = await a.priv<{ id: number; autoriza_ensaio: boolean; autoriza_imagem: boolean }>("select id::int as id, autoriza_ensaio, autoriza_imagem from consentimento_registro order by id");
    assert.deepEqual(reg.map((r) => [r.autoriza_ensaio, r.autoriza_imagem]), [[true, false], [true, true], [true, false]]);
    const hist = await texto(await a.pedir(`/clientes/${id}/consentimentos`, { cookie: a.cookieA }));
    assert.equal((hist.match(/<li><strong>\d{2}\/\d{2}\/\d{4}/g) ?? []).length, 3);
    // o app nao altera nem apaga (privilegio) e o proprio dono do banco tambem nao (gatilho)
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("update consentimento_registro set autoriza_imagem = true", [])), /permission denied/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("delete from consentimento_registro", [])), /permission denied/);
    await assert.rejects(a.priv("update consentimento_registro set autoriza_imagem = true"), /somente insercao/);
    await assert.rejects(a.priv("delete from consentimento_registro"), /somente insercao/);
    await assert.rejects(a.priv("truncate consentimento_registro"), /somente insercao/);
    await assert.rejects(a.priv("update termo_consentimento set texto = 'x'"), /somente insercao/);
    await assert.rejects(a.priv("delete from termo_consentimento"), /somente insercao/);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from consentimento_registro"))[0].n, 3);
    const aud = await a.priv<{ detalhes: { termo_versao: number; finalidades_alteradas: string[] } }>("select detalhes from auditoria where acao = 'consentimento_registrado' order by id");
    assert.deepEqual(aud.map((x) => x.detalhes.finalidades_alteradas), [["a", "b"], ["b"], ["b"]]);
  } finally { await a.banco.fechar(); }
});

test("criterio 5: o termo e editavel; cada edicao cria nova versao e as antigas e os registros antigos ficam", async () => {
  const a = await montarApp();
  try {
    const id = await novaCliente(a, a.cookieA);
    const enviar = (fa: string, fb: string, termo: string) => a.pedir(`/clientes/${id}/consentimentos`, { metodo: "POST", cookie: a.cookieA, campos: { fa, fb, termo } });
    await enviar("sim", "nao", TERMO_PADRAO);
    const novo = "Termo revisado v2 <b>com html</b>.\nSegunda linha.";
    assert.equal((await enviar("sim", "sim", novo)).status, 303);
    const termos = await a.priv<{ versao: number; texto: string }>("select versao, texto from termo_consentimento order by versao");
    assert.deepEqual(termos, [{ versao: 1, texto: TERMO_PADRAO }, { versao: 2, texto: novo }]);
    const regs = await a.priv<{ termo_versao: number }>("select termo_versao from consentimento_registro order by id");
    assert.deepEqual(regs.map((r) => r.termo_versao), [1, 2], "registro antigo continua ligado a versao antiga");
    const h = await texto(await a.pedir(`/clientes/${id}/consentimentos`, { cookie: a.cookieA }));
    assert.ok(h.includes("v2") && !h.includes("v2 (provisória)") && h.includes("Termo revisado v2 &lt;b&gt;com html&lt;/b&gt;."));
    assert.ok(!h.includes("<b>com html</b>"));
    // so editar o termo (respostas iguais) cria versao 3 sem novo registro
    await enviar("sim", "sim", "Terceira redacao");
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from termo_consentimento"))[0].n, 3);
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from consentimento_registro"))[0].n, 2);
    const aud = await a.priv<{ detalhes: { versao: number } }>("select detalhes from auditoria where acao = 'termo_consentimento_editado' order by id");
    assert.deepEqual(aud.map((x) => x.detalhes.versao), [2, 3]);
    assert.ok(!JSON.stringify(aud).includes("redacao"), "auditoria sem o texto do termo");
  } finally { await a.banco.fechar(); }
});

test("seguranca: HTML escapado, sem script ou estilo inline nas telas novas", async () => {
  const a = await montarApp();
  try {
    const id = await novaCliente(a, a.cookieA, "<script>alert(1)</script> Ana");
    await a.pedir(`/clientes/${id}/saude`, { metodo: "POST", cookie: a.cookieA, campos: { obs_saude: '"><img src=x onerror=alert(1)>' } });
    await a.pedir(`/clientes/${id}/consentimentos`, { metodo: "POST", cookie: a.cookieA, campos: { fa: "sim", fb: "nao", termo: "<script>x</script>" } });
    for (const c of [`/clientes/${id}`, `/clientes/${id}/saude`, `/clientes/${id}/consentimentos`]) {
      const h = await texto(await a.pedir(c, { cookie: a.cookieA }));
      assert.ok(!/<script|<img src=x/i.test(h), c);
      assert.ok(!/<[^>]*\s(style|on[a-z]+)=/i.test(h), c + " inline");
    }
    assert.equal((await a.pedir("/clientes/nao-e-um-id/saude", { cookie: a.cookieA })).status, 404);
    assert.equal((await a.pedir(`/clientes/${crypto.randomUUID()}/consentimentos`, { cookie: a.cookieA })).status, 404);
  } finally { await a.banco.fechar(); }
});

// ---------- isolamento A x B ----------
test("isolamento A x B (telas): A nao ve nem grava saude ou consentimento de B; estudio_id do formulario e ignorado", async () => {
  const a = await montarApp();
  try {
    const idA = await novaCliente(a, a.cookieA, "Cliente Da A");
    const idB = await novaCliente(a, a.cookieB, "Cliente Da B", "(21) 98888-7777");
    await a.pedir(`/clientes/${idB}/saude`, { metodo: "POST", cookie: a.cookieB, campos: { semanas: "20", obs_saude: "SEGREDO-DE-B" } });
    await a.pedir(`/clientes/${idB}/consentimentos`, { metodo: "POST", cookie: a.cookieB, campos: { fa: "sim", fb: "sim", termo: "Termo exclusivo de B" } });
    for (const p of ["saude", "consentimentos"]) {
      for (const metodo of ["GET", "POST"]) {
        const r = await a.pedir(`/clientes/${idB}/${p}`, { metodo, cookie: a.cookieA, campos: metodo === "POST" ? { semanas: "1", fa: "nao", fb: "nao", termo: "invadido", estudio_id: a.estudioB } : undefined });
        assert.equal(r.status, 404, `${p} ${metodo}`);
        const h = await texto(r);
        assert.ok(!/SEGREDO-DE-B|Termo exclusivo|Cliente Da B/.test(h));
      }
    }
    const fichaB = await a.pedir(`/clientes/${idB}`, { cookie: a.cookieA });
    assert.equal(fichaB.status, 404);
    assert.ok(!(await texto(fichaB)).includes("SEGREDO-DE-B"));
    // estudio_id do formulario nao define o estudio do registro novo
    await a.pedir(`/clientes/${idA}/consentimentos`, { metodo: "POST", cookie: a.cookieA, campos: { fa: "sim", fb: "nao", termo: "Termo da A", estudio_id: a.estudioB } });
    await a.pedir(`/clientes/${idA}/saude`, { metodo: "POST", cookie: a.cookieA, campos: { semanas: "10", estudio_id: a.estudioB } });
    for (const t of ["consentimento_registro", "termo_consentimento", "cliente_saude"]) {
      const ests = await a.priv<{ estudio_id: string }>(`select estudio_id from ${t} order by estudio_id`);
      const esperado = t === "termo_consentimento" ? 2 : 1; // termo: v1 provisoria + a versao editada
      assert.equal(ests.filter((x) => x.estudio_id === a.estudioA).length, esperado, t);
      assert.equal(ests.filter((x) => x.estudio_id === a.estudioB).length, esperado, t);
    }
    // o termo de A nao aparece para B e vice-versa
    const telaB = await texto(await a.pedir(`/clientes/${idB}/consentimentos`, { cookie: a.cookieB }));
    assert.ok(telaB.includes("Termo exclusivo de B") && !telaB.includes("Termo da A"));
    const telaA = await texto(await a.pedir(`/clientes/${idA}/consentimentos`, { cookie: a.cookieA }));
    assert.ok(telaA.includes("Termo da A") && !telaA.includes("Termo exclusivo de B"));
    assert.equal((await a.priv<{ semanas_gestacao: number }>("select semanas_gestacao from cliente_saude where cliente_id = $1", [idB]))[0].semanas_gestacao, 20);
  } finally { await a.banco.fechar(); }
});

test("isolamento A x B (banco): saude, termo e consentimento de B invisiveis, imutaveis e nao criaveis por A", async () => {
  const a = await montarApp();
  try {
    const idA = await novaCliente(a, a.cookieA, "Cliente Da A");
    const idB = await novaCliente(a, a.cookieB, "Cliente Da B", "(21) 98888-7777");
    await a.pedir(`/clientes/${idB}/saude`, { metodo: "POST", cookie: a.cookieB, campos: { semanas: "20" } });
    await a.pedir(`/clientes/${idB}/consentimentos`, { metodo: "POST", cookie: a.cookieB, campos: { fa: "sim", fb: "sim", termo: "Termo de B" } });
    await a.pedir(`/clientes/${idA}/saude`, { metodo: "POST", cookie: a.cookieA, campos: { semanas: "10" } });
    await a.banco.comEstudio(a.estudioA, async (tx) => {
      assert.deepEqual((await tx.consultar<{ semanas_gestacao: number }>("select semanas_gestacao from cliente_saude")).map((x) => x.semanas_gestacao), [10]);
      for (const t of ["cliente_saude", "consentimento_registro", "termo_consentimento"]) {
        assert.equal((await tx.consultar(`select 1 from ${t} where estudio_id = $1`, [a.estudioB])).length, 0, t);
      }
      assert.equal((await tx.consultar("select 1 from consentimento_registro where cliente_id = $1", [idB])).length, 0);
      assert.equal((await tx.consultar("update cliente_saude set semanas_gestacao = 45 where cliente_id = $1 returning 1", [idB])).length, 0);
    });
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into cliente_saude(estudio_id, cliente_id, semanas_gestacao) values ($1, $2, 5)", [a.estudioB, idB])), /row-level security/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into cliente_saude(cliente_id, semanas_gestacao) values ($1, 5)", [idB])), /foreign key|row-level security/, "saude de A apontando para cliente de B");
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into consentimento_registro(estudio_id, cliente_id, autoriza_ensaio, autoriza_imagem, termo_versao, registrado_por) values ($1, $2, true, true, 1, $3)", [a.estudioB, idB, a.usuarioB])), /row-level security/);
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into consentimento_registro(cliente_id, autoriza_ensaio, autoriza_imagem, termo_versao, registrado_por) values ($1, true, true, 1, $2)", [idB, a.usuarioA])), /foreign key|row-level security/, "consentimento de A para cliente de B");
    await assert.rejects(a.banco.comEstudio(a.estudioA, (tx) => tx.executar("insert into termo_consentimento(estudio_id, versao, texto, criado_por) values ($1, 9, 'x', $2)", [a.estudioB, a.usuarioB])), /row-level security/);
    await a.banco.semEstudio(async (tx) => {
      for (const t of ["cliente_saude", "consentimento_registro", "termo_consentimento"]) assert.equal((await tx.consultar(`select 1 from ${t}`)).length, 0, t + " sem estudio");
    });
    assert.equal((await a.priv<{ n: number }>("select count(*)::int as n from cliente_saude"))[0].n, 2);
  } finally { await a.banco.fechar(); }
});

test("esquema: tabelas novas passam no meta-teste (estudio_id NOT NULL, RLS forcada, politica)", async () => {
  const a = await montarApp();
  try {
    assert.deepEqual(await auditarEsquema(a.banco), []);
    const t = await a.priv<{ tabela: string }>("select relname as tabela from pg_class where relname in ('cliente_saude', 'termo_consentimento', 'consentimento_registro') and relforcerowsecurity and relrowsecurity order by 1");
    assert.deepEqual(t.map((x) => x.tabela), ["cliente_saude", "consentimento_registro", "termo_consentimento"]);
    const n = await a.priv<{ relname: string; attnotnull: boolean }>("select c.relname, a.attnotnull from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relname in ('cliente_saude', 'termo_consentimento', 'consentimento_registro') and a.attname = 'estudio_id'");
    assert.equal(n.length, 3);
    assert.ok(n.every((x) => x.attnotnull));
  } finally { await a.banco.fechar(); }
});
