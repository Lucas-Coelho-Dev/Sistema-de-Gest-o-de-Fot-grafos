// US-E1-01 (TSK-0020): senha em hash, login sem estudio, bloqueio, sessao, origem. Dados 100% ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import {
  Autenticacao, gerarHashSenha, verificarSenha, iguaisEmTempoConstante, gerarToken, resumoToken, ITERACOES_PADRAO, PADROES_AUTH,
} from "../src/nucleo/autenticacao.ts";
import { criarManipulador } from "../src/nucleo/manipulador.ts";
import { auditarEsquema } from "../src/nucleo/banco-esquema.ts";

const PORTA = 4320;
const ORIGEM = `http://127.0.0.1:${PORTA}`;
const SENHA = "Senha-Ficticia-123";
const RAPIDO = { iteracoes: 1000 }; // so nos testes (o padrao real e 600.000 e tem teste proprio)

class Relogio {
  t = new Date("2026-12-07T12:00:00Z").getTime();
  agora = () => new Date(this.t);
  avancarMin(m: number) { this.t += m * 60_000; }
}

async function montar(opcoes: Partial<typeof PADROES_AUTH> = {}) {
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  const relogio = new Relogio();
  const auth = new Autenticacao(banco, { ...RAPIDO, ...opcoes }, relogio.agora);
  const estudioA = await auth.criarEstudio("Estudio Ficticio A");
  const estudioB = await auth.criarEstudio("Estudio Ficticio B");
  const ua = await auth.criarUsuario(estudioA, { email: "Ana.Teste@exemplo.test", nome: "Ana Teste", senha: SENHA });
  const ub = await auth.criarUsuario(estudioB, { email: "bia.teste@exemplo.test", nome: "Bia Teste", senha: "Outra-Senha-456" });
  return { banco, relogio, auth, estudioA, estudioB, ua, ub };
}
const priv = <T>(banco: BancoPGlite, sql: string) => banco.transacaoPrivilegiada((tx) => tx.consultar<T>(sql));

// ---------- hash de senha ----------
test("hash: PBKDF2-SHA256, sal aleatorio por senha, 600.000 iteracoes por padrao, nunca a senha legivel", async () => {
  assert.equal(ITERACOES_PADRAO, 600_000);
  assert.equal(PADROES_AUTH.iteracoes, 600_000);
  const h1 = await gerarHashSenha(SENHA); // parametros reais
  const h2 = await gerarHashSenha(SENHA, 1000);
  const [alg, it, sal, hash] = h1.split("$");
  assert.equal(alg, "pbkdf2-sha256");
  assert.equal(it, "600000");
  assert.ok(sal.length >= 21 && hash.length >= 42);
  assert.ok(!h1.includes(SENHA));
  assert.notEqual(h1.split("$")[2], h2.split("$")[2], "sal diferente a cada hash");
  assert.ok(await verificarSenha(SENHA, h1));
  assert.ok(await verificarSenha(SENHA, h2), "cada hash guarda as proprias iteracoes");
  assert.ok(!(await verificarSenha(SENHA + "x", h1)));
});

test("hash: formatos invalidos/adulterados sao recusados sem lancar erro", async () => {
  const h = await gerarHashSenha(SENHA, 1000);
  for (const ruim of ["", "texto", "pbkdf2-sha256$1000$a$b", "md5$1000$AAAA$BBBB", h.replace("$1000$", "$99999999999$"), h.replace("$1000$", "$0$"), h + "$x", h.slice(0, -3) + "!!!"]) {
    assert.equal(await verificarSenha(SENHA, ruim), false, ruim);
  }
  await assert.rejects(gerarHashSenha(""), /obrigatoria/);
  await assert.rejects(gerarHashSenha("x", 0), /iteracoes/);
});

test("comparacao em tempo constante: resultado correto, inclusive com tamanhos diferentes", () => {
  const a = new Uint8Array([1, 2, 3]);
  assert.ok(iguaisEmTempoConstante(a, new Uint8Array([1, 2, 3])));
  assert.ok(!iguaisEmTempoConstante(a, new Uint8Array([1, 2, 4])));
  assert.ok(!iguaisEmTempoConstante(a, new Uint8Array([1, 2])));
  assert.ok(!iguaisEmTempoConstante(a, new Uint8Array([1, 2, 3, 0])));
});

test("token: 256 bits aleatorios, base64url; resumo SHA-256 estavel", async () => {
  const t1 = gerarToken(), t2 = gerarToken();
  assert.match(t1, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(t1, t2);
  assert.equal(await resumoToken("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

// ---------- criterio 2: nenhuma senha legivel no banco ----------
test("US-E1-01 criterio 2: inspecao do banco mostra so hash (nenhuma senha legivel)", async () => {
  const { banco } = await montar();
  try {
    const linhas = await priv<{ email: string; senha_hash: string }>(banco, "select email, senha_hash from usuario order by email");
    assert.equal(linhas.length, 2);
    for (const l of linhas) {
      assert.match(l.senha_hash, /^pbkdf2-sha256\$1000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]{43}$/);
      assert.ok(!l.senha_hash.includes("Senha") && !l.senha_hash.includes("Outra"));
    }
    assert.equal(linhas[0].email, "ana.teste@exemplo.test", "e-mail normalizado em minusculas");
    console.log("EVIDENCIA consulta 'select email, senha_hash from usuario':", JSON.stringify(linhas));
  } finally { await banco.fechar(); }
});

// ---------- login sem estudio: funcoes SECURITY DEFINER ----------
test("login sem estudio: funcoes definer com search_path fixo, EXECUTE so para app_rls, RLS continua ligada", async () => {
  const { banco } = await montar();
  try {
    const f = await priv<{ proname: string; definer: boolean; cfg: string[]; publico: boolean; app: boolean }>(banco,
      `select p.proname, p.prosecdef as definer, p.proconfig as cfg,
              has_function_privilege('public', p.oid, 'execute') as publico,
              has_function_privilege('app_rls', p.oid, 'execute') as app
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('login_buscar', 'sessao_localizar') order by 1`);
    assert.equal(f.length, 2);
    for (const x of f) {
      assert.equal(x.definer, true, x.proname);
      assert.deepEqual(x.cfg, ["search_path=pg_catalog, public"], x.proname);
      assert.equal(x.publico, false, `${x.proname}: PUBLIC sem EXECUTE`);
      assert.equal(x.app, true, x.proname);
    }
    // sem estudio, a RLS esconde tudo: so as funcoes enxergam o usuario
    await banco.semEstudio(async (tx) => {
      assert.deepEqual(await tx.consultar("select id from usuario"), []);
      assert.equal((await tx.consultar("select * from login_buscar($1)", ["ana.teste@exemplo.test"])).length, 1);
      assert.equal((await tx.consultar("select * from login_buscar($1)", ["ANA.teste@exemplo.test"])).length, 1);
      assert.equal((await tx.consultar("select * from login_buscar($1)", ["nao@existe.test"])).length, 0);
    });
    const rls = await priv<{ relname: string; forcada: boolean }>(banco, "select relname, relforcerowsecurity as forcada from pg_class where relname in ('usuario','sessao')");
    assert.ok(rls.every((r) => r.forcada));
    assert.deepEqual(await auditarEsquema(banco), []);
  } finally { await banco.fechar(); }
});

test("login_buscar so devolve as colunas indispensaveis (sem nome, sem e-mail)", async () => {
  const { banco } = await montar();
  try {
    const [r] = await banco.semEstudio((tx) => tx.consultar<Record<string, unknown>>("select * from login_buscar($1)", ["ana.teste@exemplo.test"]));
    assert.deepEqual(Object.keys(r).sort(), ["ativo", "bloqueado_ate", "estudio_id", "senha_hash", "tentativas_falhas", "usuario_id"]);
  } finally { await banco.fechar(); }
});

// ---------- criterio 1 ----------
test("US-E1-01 criterio 1: senha correta entra no estudio certo; incorreta falha igual para e-mail inexistente", async () => {
  const { banco, auth, estudioA, estudioB } = await montar();
  try {
    const ok = await auth.login("ANA.Teste@Exemplo.test ", SENHA);
    assert.ok(ok.ok && ok.estudioId === estudioA);
    const s = await auth.sessao(ok.ok ? ok.token : null);
    assert.ok(s.estado === "ativa" && s.estudioNome === "Estudio Ficticio A" && s.usuarioNome === "Ana Teste");
    const b = await auth.login("bia.teste@exemplo.test", "Outra-Senha-456");
    assert.ok(b.ok && b.estudioId === estudioB);
    const erradaReal = await auth.login("ana.teste@exemplo.test", "errada");
    const inexistente = await auth.login("ninguem@exemplo.test", "errada");
    const semFormato = await auth.login("sem-arroba", SENHA);
    assert.deepEqual(erradaReal, { ok: false });
    assert.deepEqual(inexistente, { ok: false });
    assert.deepEqual(semFormato, { ok: false });
    assert.deepEqual(await auth.login("ana.teste@exemplo.test", ""), { ok: false });
    assert.deepEqual(await auth.login(null, undefined), { ok: false });
    assert.deepEqual(await auth.login("ana.teste@exemplo.test", "x".repeat(5000)), { ok: false });
  } finally { await banco.fechar(); }
});

test("senha errada e e-mail inexistente levam tempo semelhante (nao revela o e-mail)", async () => {
  const { banco, auth } = await montar({ iteracoes: 60_000 });
  try {
    await auth.login("ninguem@exemplo.test", "x"); // aquece (cria o hash falso)
    const medir = async (email: string) => {
      const ini = performance.now();
      for (let i = 0; i < 3; i++) await auth.login(email, "errada-" + i);
      return performance.now() - ini;
    };
    const real = await medir("ana.teste@exemplo.test");
    const falso = await medir("ninguem@exemplo.test");
    const razao = falso / real;
    assert.ok(razao > 0.5 && razao < 2, `razao de tempo ${razao.toFixed(2)} (real ${real.toFixed(0)} ms, inexistente ${falso.toFixed(0)} ms)`);
  } finally { await banco.fechar(); }
});

// ---------- criterio 3: bloqueio ----------
test("US-E1-01 criterio 3: 5 erros seguidos bloqueiam, registram na auditoria, e o bloqueio expira", async () => {
  const { banco, auth, relogio, estudioA, ua } = await montar();
  try {
    for (let i = 0; i < 4; i++) assert.deepEqual(await auth.login("ana.teste@exemplo.test", "errada"), { ok: false });
    const [antes] = await priv<{ tentativas_falhas: number; bloqueado_ate: Date | null }>(banco, "select tentativas_falhas, bloqueado_ate from usuario where email = 'ana.teste@exemplo.test'");
    assert.equal(antes.tentativas_falhas, 4);
    assert.equal(antes.bloqueado_ate, null);
    assert.deepEqual(await auth.login("ana.teste@exemplo.test", "errada"), { ok: false }); // 5o erro
    const [dep] = await priv<{ tentativas_falhas: number; bloqueado_ate: Date }>(banco, "select tentativas_falhas, bloqueado_ate from usuario where email = 'ana.teste@exemplo.test'");
    assert.equal(new Date(dep.bloqueado_ate).getTime(), relogio.t + 15 * 60_000);
    // senha CORRETA durante o bloqueio tambem e recusada
    assert.deepEqual(await auth.login("ana.teste@exemplo.test", SENHA), { ok: false });
    relogio.avancarMin(14);
    assert.deepEqual(await auth.login("ana.teste@exemplo.test", SENHA), { ok: false });
    relogio.avancarMin(2);
    const ok = await auth.login("ana.teste@exemplo.test", SENHA);
    assert.ok(ok.ok);
    const [lib] = await priv<{ tentativas_falhas: number; bloqueado_ate: Date | null }>(banco, "select tentativas_falhas, bloqueado_ate from usuario where email = 'ana.teste@exemplo.test'");
    assert.deepEqual([lib.tentativas_falhas, lib.bloqueado_ate], [0, null]);
    const aud = await priv<{ acao: string; estudio_id: string; usuario_id: string }>(banco, "select acao, estudio_id, usuario_id from auditoria order by id");
    assert.deepEqual(aud.map((a) => a.acao), ["login_falha", "login_falha", "login_falha", "login_falha", "login_bloqueado", "login_recusado_bloqueio", "login_recusado_bloqueio", "login_ok"]);
    assert.ok(aud.every((a) => a.estudio_id === estudioA && a.usuario_id === ua));
    const det = await priv<{ detalhes: string }>(banco, "select detalhes::text as detalhes from auditoria where acao = 'login_bloqueado'");
    assert.ok(!det[0].detalhes.includes(SENHA));
  } finally { await banco.fechar(); }
});

test("sucesso no meio zera o contador: erros so contam quando seguidos", async () => {
  const { banco, auth } = await montar();
  try {
    for (let i = 0; i < 4; i++) await auth.login("ana.teste@exemplo.test", "errada");
    assert.ok((await auth.login("ana.teste@exemplo.test", SENHA)).ok);
    for (let i = 0; i < 4; i++) await auth.login("ana.teste@exemplo.test", "errada");
    assert.ok((await auth.login("ana.teste@exemplo.test", SENHA)).ok, "4 erros apos o sucesso nao bloqueiam");
  } finally { await banco.fechar(); }
});

test("bloqueio e configuravel (limite e tempo) e nao afeta outra conta", async () => {
  const { banco, auth, relogio } = await montar({ maxTentativas: 2, bloqueioMinutos: 1 });
  try {
    await auth.login("ana.teste@exemplo.test", "x");
    await auth.login("ana.teste@exemplo.test", "x");
    assert.deepEqual(await auth.login("ana.teste@exemplo.test", SENHA), { ok: false });
    assert.ok((await auth.login("bia.teste@exemplo.test", "Outra-Senha-456")).ok);
    relogio.avancarMin(2);
    assert.ok((await auth.login("ana.teste@exemplo.test", SENHA)).ok);
  } finally { await banco.fechar(); }
});

// ---------- criterio 4: sessao ----------
test("US-E1-01 criterio 4: banco guarda so o resumo do token; expira por inatividade (deslizante) e no teto absoluto", async () => {
  const { banco, auth, relogio } = await montar({ inatividadeMinutos: 30, sessaoMaxHoras: 2 });
  try {
    const r = await auth.login("ana.teste@exemplo.test", SENHA);
    assert.ok(r.ok);
    const token = r.ok ? r.token : "";
    const linhas = await priv<{ id: string }>(banco, "select id from sessao");
    assert.equal(linhas.length, 1);
    assert.notEqual(linhas[0].id, token);
    assert.equal(linhas[0].id, await resumoToken(token));
    relogio.avancarMin(29);
    assert.equal((await auth.sessao(token)).estado, "ativa"); // uso renova
    relogio.avancarMin(29);
    assert.equal((await auth.sessao(token)).estado, "ativa");
    relogio.avancarMin(29);
    assert.equal((await auth.sessao(token)).estado, "ativa");
    relogio.avancarMin(29); // 116 min desde o login; proximo uso passa do teto de 120 min no 5o
    assert.equal((await auth.sessao(token)).estado, "ativa");
    relogio.avancarMin(10); // 126 min > teto absoluto de 2 h, mesmo com uso continuo
    assert.equal((await auth.sessao(token)).estado, "expirada");
    assert.equal((await auth.sessao(token)).estado, "invalida", "sessao expirada foi removida do banco");
    assert.equal((await priv(banco, "select id from sessao")).length, 0);
    const r2 = await auth.login("ana.teste@exemplo.test", SENHA);
    relogio.avancarMin(31);
    assert.equal((await auth.sessao(r2.ok ? r2.token : null)).estado, "expirada", "31 min sem uso");
    const acoes = (await priv<{ acao: string }>(banco, "select acao from auditoria where acao = 'sessao_expirada'"));
    assert.equal(acoes.length, 2);
  } finally { await banco.fechar(); }
});

test("sessao: token invalido, adulterado, de outro formato ou ausente e recusado", async () => {
  const { banco, auth } = await montar();
  try {
    const r = await auth.login("ana.teste@exemplo.test", SENHA);
    const token = r.ok ? r.token : "";
    for (const t of [null, undefined, "", "abc", token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"), token + "x", "' or 1=1 --"]) {
      assert.equal((await auth.sessao(t as never)).estado, "invalida", String(t));
    }
    await auth.sair(null);
    await auth.sair("lixo");
    assert.equal((await auth.sessao(token)).estado, "ativa");
  } finally { await banco.fechar(); }
});

test("logout invalida a sessao no banco e registra na auditoria; novo login gera novo token", async () => {
  const { banco, auth } = await montar();
  try {
    const r1 = await auth.login("ana.teste@exemplo.test", SENHA);
    const r2 = await auth.login("ana.teste@exemplo.test", SENHA);
    assert.ok(r1.ok && r2.ok && r1.token !== r2.token);
    await auth.sair(r1.ok ? r1.token : null);
    assert.equal((await auth.sessao(r1.ok ? r1.token : null)).estado, "invalida");
    assert.equal((await auth.sessao(r2.ok ? r2.token : null)).estado, "ativa", "so a sessao encerrada cai");
    assert.equal((await priv(banco, "select id from sessao")).length, 1);
    assert.equal((await priv(banco, "select id from auditoria where acao = 'logout'")).length, 1);
  } finally { await banco.fechar(); }
});

test("usuario inativo nao entra; sessao de usuario desativado cai", async () => {
  const { banco, auth } = await montar();
  try {
    const r = await auth.login("ana.teste@exemplo.test", SENHA);
    await banco.transacaoPrivilegiada((tx) => tx.executar("update usuario set ativo = false where email = 'ana.teste@exemplo.test'"));
    assert.equal((await auth.sessao(r.ok ? r.token : null)).estado, "expirada");
    assert.deepEqual(await auth.login("ana.teste@exemplo.test", SENHA), { ok: false });
  } finally { await banco.fechar(); }
});

test("isolamento: sessao de A nunca abre dados de B", async () => {
  const { banco, auth, estudioB } = await montar();
  try {
    const r = await auth.login("ana.teste@exemplo.test", SENHA);
    const s = await auth.sessao(r.ok ? r.token : null);
    assert.ok(s.estado === "ativa" && s.estudioId !== estudioB && s.estudioNome === "Estudio Ficticio A");
    const lidos = await banco.comEstudio(s.estado === "ativa" ? s.estudioId : "", (tx) => tx.consultar("select id from sessao where estudio_id = $1", [estudioB]));
    assert.deepEqual(lidos, []);
  } finally { await banco.fechar(); }
});

// ---------- HTTP: formularios, origem, cookie ----------
async function http() {
  const m = await montar();
  const manipulador = criarManipulador({ porta: PORTA, autenticacao: m.auth });
  const pedir = (caminho: string, o: { metodo?: string; origin?: string | null; referer?: string; corpo?: string; cookie?: string; tipo?: string } = {}) => {
    const headers: Record<string, string> = { host: `127.0.0.1:${PORTA}` };
    if (o.origin) headers.origin = o.origin;
    if (o.referer) headers.referer = o.referer;
    if (o.cookie) headers.cookie = o.cookie;
    if (o.corpo !== undefined) headers["content-type"] = o.tipo ?? "application/x-www-form-urlencoded";
    return manipulador(new Request(`http://127.0.0.1:${PORTA}${caminho}`, { method: o.metodo ?? "GET", headers, body: o.corpo }));
  };
  const form = (email: string, senha: string) => new URLSearchParams({ email, senha }).toString();
  return { ...m, pedir, form };
}
const tokenDe = (r: Response) => /sessao=([A-Za-z0-9_-]+)/.exec(r.headers.get("set-cookie") ?? "")?.[1] ?? "";

test("HTTP: login correto redireciona ao Inicio com cookie HttpOnly, SameSite=Strict, Path=/ (sem Secure em http local)", async () => {
  const { banco, pedir, form } = await http();
  try {
    const r = await pedir("/entrar", { metodo: "POST", origin: ORIGEM, corpo: form("ana.teste@exemplo.test", SENHA) });
    assert.equal(r.status, 303);
    assert.equal(r.headers.get("location"), "/inicio");
    const c = r.headers.get("set-cookie") ?? "";
    assert.match(c, /^sessao=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/$/);
    assert.ok(!/secure/i.test(c));
    const inicio = await pedir("/inicio", { cookie: `sessao=${tokenDe(r)}` });
    assert.equal(inicio.status, 200);
    const corpo = await inicio.text();
    assert.match(corpo, /Estudio Ficticio A/);
    assert.match(corpo, /Olá, Ana Teste!/);
    assert.match(inicio.headers.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.equal(inicio.headers.get("cache-control"), "no-store");
  } finally { await banco.fechar(); }
});

test("HTTP: cookie ganha Secure quando configurado (Fase 2, https)", async () => {
  const m = await montar();
  try {
    const manip = criarManipulador({ porta: PORTA, autenticacao: m.auth, cookieSeguro: true });
    const r = await manip(new Request(`${ORIGEM}/entrar`, { method: "POST", headers: { host: `127.0.0.1:${PORTA}`, origin: ORIGEM, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ email: "ana.teste@exemplo.test", senha: SENHA }).toString() }));
    assert.match(r.headers.get("set-cookie") ?? "", /; Secure$/);
  } finally { await m.banco.fechar(); }
});

test("HTTP: mensagem de erro identica para senha errada e e-mail inexistente (e para conta bloqueada)", async () => {
  const { banco, pedir, form } = await http();
  try {
    const ped = (e: string, s: string) => pedir("/entrar", { metodo: "POST", origin: ORIGEM, corpo: form(e, s) });
    const a = await ped("ana.teste@exemplo.test", "errada");
    const b = await ped("ninguem@exemplo.test", "errada");
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    const norm = (t: string, e: string) => t.replaceAll(e, "EMAIL");
    const ta = norm(await a.text(), "ana.teste@exemplo.test");
    const tb = norm(await b.text(), "ninguem@exemplo.test");
    assert.equal(ta, tb, "paginas identicas");
    assert.match(ta, /E-mail ou senha incorretos/);
    assert.ok(!ta.includes("errada"), "senha nunca volta na pagina");
    assert.ok(!a.headers.has("set-cookie"));
    for (let i = 0; i < 4; i++) await ped("ana.teste@exemplo.test", "errada");
    const bloqueada = await ped("ana.teste@exemplo.test", SENHA);
    assert.equal(bloqueada.status, 401);
    assert.equal(norm(await bloqueada.text(), "ana.teste@exemplo.test"), ta, "bloqueada tem a mesma resposta (nao revela que a conta existe)");
    assert.ok(!bloqueada.headers.has("set-cookie"));
  } finally { await banco.fechar(); }
});

test("HTTP: campos vazios mostram erro de preenchimento (400) sem consultar senha", async () => {
  const { banco, pedir, form } = await http();
  try {
    const r = await pedir("/entrar", { metodo: "POST", origin: ORIGEM, corpo: form("", "") });
    assert.equal(r.status, 400);
    assert.match(await r.text(), /E-mail: preencha este campo/);
  } finally { await banco.fechar(); }
});

test("HTTP: todo POST exige Origin/Referer de 127.0.0.1:porta (envio por outro site e recusado)", async () => {
  const { banco, pedir, form, auth } = await http();
  try {
    const corpo = form("ana.teste@exemplo.test", SENHA);
    const cenarios: Array<[string, { origin?: string | null; referer?: string }]> = [
      ["origem de outro site", { origin: "https://evil.example.com" }],
      ["origem null", { origin: "null" }],
      ["porta errada", { origin: "http://127.0.0.1:9999" }],
      ["https", { origin: `https://127.0.0.1:${PORTA}` }],
      ["sem Origin nem Referer", {}],
      ["Referer de outro site", { referer: "https://evil.example.com/entrar" }],
      ["Referer invalido", { referer: "::::" }],
      ["Origin parecido", { origin: `http://127.0.0.1:${PORTA}.evil.com` }],
    ];
    for (const [nome, c] of cenarios) {
      const r = await pedir("/entrar", { metodo: "POST", corpo, ...c });
      assert.equal(r.status, 403, nome);
      assert.ok(!r.headers.has("set-cookie"), nome);
    }
    assert.equal((await pedir("/entrar", { metodo: "POST", corpo, referer: `${ORIGEM}/entrar` })).status, 303, "Referer legitimo vale quando nao ha Origin");
    assert.equal((await pedir("/entrar", { metodo: "POST", corpo, origin: `http://localhost:${PORTA}` })).status, 303);
    // logout: sem origem, a sessao NAO e encerrada
    const r = await auth.login("ana.teste@exemplo.test", SENHA);
    const token = r.ok ? r.token : "";
    const semOrigem = await pedir("/sair", { metodo: "POST", cookie: `sessao=${token}`, corpo: "" });
    assert.equal(semOrigem.status, 403);
    assert.equal((await auth.sessao(token)).estado, "ativa");
  } finally { await banco.fechar(); }
});

test("HTTP: POST com tipo de conteudo errado ou corpo gigante e recusado; metodo estranho da 405", async () => {
  const { banco, pedir } = await http();
  try {
    assert.equal((await pedir("/entrar", { metodo: "POST", origin: ORIGEM, corpo: "{}", tipo: "application/json" })).status, 400);
    assert.equal((await pedir("/entrar", { metodo: "POST", origin: ORIGEM, corpo: "email=" + "a".repeat(9000) })).status, 400);
    assert.equal((await pedir("/entrar", { metodo: "PUT", origin: ORIGEM })).status, 405);
    assert.equal((await pedir("/entrar", { metodo: "DELETE", origin: ORIGEM })).status, 405);
  } finally { await banco.fechar(); }
});

test("HTTP: sem sessao ou sessao expirada o Inicio redireciona ao login (com aviso de inatividade)", async () => {
  const { banco, pedir, form, relogio } = await http();
  try {
    const sem = await pedir("/inicio");
    assert.equal(sem.status, 303);
    assert.equal(sem.headers.get("location"), "/entrar");
    const falso = await pedir("/inicio", { cookie: `sessao=${gerarToken()}` });
    assert.equal(falso.headers.get("location"), "/entrar");
    assert.match(falso.headers.get("set-cookie") ?? "", /Max-Age=0/);
    const r = await pedir("/entrar", { metodo: "POST", origin: ORIGEM, corpo: form("ana.teste@exemplo.test", SENHA) });
    const cookie = `sessao=${tokenDe(r)}`;
    relogio.avancarMin(31);
    const exp = await pedir("/inicio", { cookie });
    assert.equal(exp.status, 303);
    assert.equal(exp.headers.get("location"), "/entrar?expirou=1");
    const tela = await (await pedir("/entrar?expirou=1")).text();
    assert.match(tela, /Sua sessão terminou por inatividade/);
    assert.equal((await pedir("/inicio", { cookie })).headers.get("location"), "/entrar");
  } finally { await banco.fechar(); }
});

test("HTTP: Sair (POST) encerra a sessao no banco e limpa o cookie; GET so mostra a confirmacao", async () => {
  const { banco, pedir, form } = await http();
  try {
    const r = await pedir("/entrar", { metodo: "POST", origin: ORIGEM, corpo: form("ana.teste@exemplo.test", SENHA) });
    const cookie = `sessao=${tokenDe(r)}`;
    const conf = await pedir("/sair", { cookie });
    assert.equal(conf.status, 200);
    assert.match(await conf.text(), /<form method="post" action="\/sair">/);
    assert.equal((await pedir("/inicio", { cookie })).status, 200, "GET /sair nao encerra");
    const sair = await pedir("/sair", { metodo: "POST", origin: ORIGEM, cookie, corpo: "" });
    assert.equal(sair.status, 303);
    assert.equal(sair.headers.get("location"), "/entrar");
    assert.match(sair.headers.get("set-cookie") ?? "", /^sessao=; Max-Age=0; HttpOnly; SameSite=Strict; Path=\/$/);
    assert.equal((await pedir("/inicio", { cookie })).status, 303, "token antigo nao vale mais");
    assert.equal((await priv(banco, "select id from sessao")).length, 0);
  } finally { await banco.fechar(); }
});

test("HTTP: e-mail digitado e escapado na pagina de erro (XSS) e a pagina de login nao tem inline", async () => {
  const { banco, pedir, form } = await http();
  try {
    const mal = `"><script>alert(1)</script>@x.test`;
    const r = await pedir("/entrar", { metodo: "POST", origin: ORIGEM, corpo: form(mal, "abc") });
    const t = await r.text();
    assert.ok(!t.includes("<script>"));
    assert.ok(!/\sstyle=|\sonclick=|<script/i.test(t));
    assert.match(t, /autocomplete="username"/);
    assert.match(t, /autocomplete="current-password"/);
    assert.match(t, /type="password"/);
  } finally { await banco.fechar(); }
});

test("sem autenticacao configurada as rotas nao existem (404)", async () => {
  const manip = criarManipulador({ porta: PORTA });
  const r = await manip(new Request(`${ORIGEM}/entrar`, { headers: { host: `127.0.0.1:${PORTA}` } }));
  assert.equal(r.status, 404);
});
