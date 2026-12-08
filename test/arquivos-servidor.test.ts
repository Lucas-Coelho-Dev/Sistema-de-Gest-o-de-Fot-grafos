// G02 (TSK-0054): servidor real (node:http, 127.0.0.1, porta 4332) - chave obrigatoria, .dados fora do alcance por URL,
// rota /arquivos de ponta a ponta pelo adaptador. Nenhum teste abre o banco do fundador (.dados/banco): bancos em memoria.
import { test } from "node:test";
import assert from "node:assert/strict";
import { request, type Server } from "node:http";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { ArmazenamentoPasta } from "../src/adaptadores/local/armazenamento-pasta.ts";
import { iniciarServidor } from "../src/adaptadores/local/servidor.ts";
import { lerChaveDoEnv, prepararChaveArquivos } from "../src/adaptadores/local/chave-arquivos.ts";
import { Autenticacao, resumoToken } from "../src/nucleo/autenticacao.ts";
import { ChavesLinks, ErroChave, assinarLink, decodificarChave } from "../src/nucleo/links-assinados.ts";
import { CHAVE_TESTE } from "./chave-teste.ts";
import { fluxoDe, uuid } from "./contrato-armazenamento.ts";

const PORTA = 4332;
const RAIZ_APP = join(import.meta.dirname, "..");

function pedirCru(caminho: string, cabecalhos: Record<string, string> = {}): Promise<{ status: number; corpo: Buffer; cabecalhos: Record<string, string | string[] | undefined> }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: PORTA, path: caminho, method: "GET", headers: { host: `127.0.0.1:${PORTA}`, ...cabecalhos }, agent: false, timeout: 5000 }, (res) => {
      const partes: Buffer[] = [];
      res.on("data", (d: Buffer) => partes.push(d));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, corpo: Buffer.concat(partes), cabecalhos: res.headers }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}
const fechar = (s: Server) => new Promise<void>((r) => s.close(() => r()));

// ---------------------------------------------------------------------------------------------
// Criterio 4: o servidor nao inicia sem ARQUIVOS_CHAVE ou com menos de 32 bytes
// ---------------------------------------------------------------------------------------------
test("iniciarServidor NAO inicia sem chave, com chave vazia, nao-base64 ou com menos de 32 bytes (e nao abre a porta)", async () => {
  const b64 = (n: number) => btoa(String.fromCharCode(...new Uint8Array(n).map((_, i) => (i * 5 + 1) & 255)));
  for (const ruim of [undefined, "", "   ", "curta", "x".repeat(10), b64(1), b64(16), b64(31), "!!!!!!!!!!", "%%%".repeat(20), "chave com espacos no meio ".repeat(3)]) {
    await assert.rejects(iniciarServidor(PORTA, { arquivosChave: ruim }), ErroChave, JSON.stringify(ruim));
  }
  // nenhuma das tentativas abriu a porta
  await assert.rejects(pedirCru("/saude"), /ECONNREFUSED|connect/);
  // 32 bytes exatos: inicia, so em 127.0.0.1
  const s = await iniciarServidor(PORTA, { arquivosChave: b64(32) });
  try {
    const a = s.address();
    assert.ok(a && typeof a === "object" && a.address === "127.0.0.1");
    assert.equal((await pedirCru("/saude")).status, 200);
  } finally { await fechar(s); }
});

test("processo real: `node servidor.ts` com ARQUIVOS_CHAVE curta sai com erro ANTES de abrir banco ou porta e nao mostra a chave", () => {
  const curta = "chave-curta-ficticia";
  const r = spawnSync(process.execPath, [join(RAIZ_APP, "src", "adaptadores", "local", "servidor.ts")], {
    env: { ...process.env, ARQUIVOS_CHAVE: curta, PORTA: "4333" }, encoding: "utf8", timeout: 30_000, cwd: RAIZ_APP,
  });
  assert.equal(r.status, 1, `saida: ${r.stdout} ${r.stderr}`);
  assert.match(r.stderr, /SERVIDOR NAO INICIADO/);
  assert.match(r.stderr, /32 bytes/);
  assert.ok(!r.stdout.includes(curta) && !r.stderr.includes(curta), "a chave nunca e impressa");
  assert.ok(!/Servidor em http/.test(r.stdout), "nao chegou a subir");
});

test("prepararChaveArquivos: ambiente valido, curta/invalida (erro, sem trocar em silencio), gerada na primeira execucao e reaproveitada depois", () => {
  const pasta = mkdtempSync(join(tmpdir(), "app-env-"));
  try {
    // 1) ambiente valido: usa e NAO cria arquivo
    const valida = CHAVE_TESTE;
    assert.deepEqual(prepararChaveArquivos({ env: { ARQUIVOS_CHAVE: valida }, pastaApp: pasta }), { chave: valida, origem: "ambiente" });
    assert.equal(existsSync(join(pasta, ".env")), false);
    // 2) ambiente curto: erro, e NAO gera chave nova por cima
    assert.throws(() => prepararChaveArquivos({ env: { ARQUIVOS_CHAVE: "curta" }, pastaApp: pasta }), ErroChave);
    assert.equal(existsSync(join(pasta, ".env")), false, "chave presente mas invalida nunca e substituida");
    // 3) nada em lugar nenhum: gera, grava no .env local, nao devolve valor curto
    const g = prepararChaveArquivos({ env: {}, pastaApp: pasta });
    assert.equal(g.origem, "gerada");
    assert.ok(decodificarChave(g.chave).length >= 32);
    const conteudo = readFileSync(join(pasta, ".env"), "utf8");
    assert.equal(lerChaveDoEnv(conteudo), g.chave);
    // 4) segunda execucao: reaproveita a mesma chave
    assert.deepEqual(prepararChaveArquivos({ env: {}, pastaApp: pasta }), { chave: g.chave, origem: ".env" });
    // 5) variavel vazia no ambiente conta como ausente (usa a do .env)
    assert.deepEqual(prepararChaveArquivos({ env: { ARQUIVOS_CHAVE: "" }, pastaApp: pasta }), { chave: g.chave, origem: ".env" });
    // 6) ambiente tem prioridade sobre o .env
    assert.equal(prepararChaveArquivos({ env: { ARQUIVOS_CHAVE: valida }, pastaApp: pasta }).origem, "ambiente");
    // duas geracoes em pastas diferentes dao chaves diferentes (aleatoria)
    const outra = mkdtempSync(join(tmpdir(), "app-env-"));
    try { assert.notEqual(prepararChaveArquivos({ env: {}, pastaApp: outra }).chave, g.chave); } finally { rmSync(outra, { recursive: true, force: true }); }
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

test("prepararChaveArquivos: .env existente com outras variaveis e preservado; chave curta no .env e erro e o arquivo fica intacto", () => {
  const pasta = mkdtempSync(join(tmpdir(), "app-env-"));
  try {
    const original = "# comentario\nWHATSAPP_CONTATO=551100000000"; // sem quebra de linha no fim
    writeFileSync(join(pasta, ".env"), original);
    const g = prepararChaveArquivos({ env: {}, pastaApp: pasta });
    const depois = readFileSync(join(pasta, ".env"), "utf8");
    assert.ok(depois.startsWith(original + "\n"), "conteudo anterior preservado");
    assert.equal(lerChaveDoEnv(depois), g.chave);
    assert.equal(lerChaveDoEnv("WHATSAPP_CONTATO=1\n"), undefined);
    // formas aceitas no .env
    for (const linha of [`ARQUIVOS_CHAVE="${CHAVE_TESTE}"`, `ARQUIVOS_CHAVE='${CHAVE_TESTE}'`, `export ARQUIVOS_CHAVE=${CHAVE_TESTE}`, `ARQUIVOS_CHAVE = ${CHAVE_TESTE}`]) {
      assert.equal(lerChaveDoEnv(`# x\r\n${linha}\r\n`), CHAVE_TESTE, linha);
    }
    // chave curta no .env
    const p2 = mkdtempSync(join(tmpdir(), "app-env-"));
    try {
      writeFileSync(join(p2, ".env"), "ARQUIVOS_CHAVE=curta\n");
      assert.throws(() => prepararChaveArquivos({ env: {}, pastaApp: p2 }), /\.env/);
      assert.equal(readFileSync(join(p2, ".env"), "utf8"), "ARQUIVOS_CHAVE=curta\n", "arquivo intacto");
    } finally { rmSync(p2, { recursive: true, force: true }); }
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

test(".env e .dados/ ficam FORA do Git (confere o .gitignore) e nenhum segredo fixo esta no codigo", () => {
  const gi = readFileSync(join(RAIZ_APP, ".gitignore"), "utf8").split(/\r?\n/).map((l) => l.trim());
  assert.ok(gi.includes(".env") && gi.includes(".env.*"));
  assert.ok(gi.includes(".dados/*"));
  for (const alvo of [".env", ".dados/objetos/x.bin", ".dados/banco"]) {
    const git = spawnSync("git", ["check-ignore", "-q", alvo], { cwd: RAIZ_APP });
    if (git.error === undefined) assert.equal(git.status, 0, `git deve ignorar ${alvo}`);
  }
  for (const arq of ["src/adaptadores/local/chave-arquivos.ts", "src/nucleo/links-assinados.ts", "src/web/arquivos.ts", "src/adaptadores/local/servidor.ts"]) {
    const fonte = readFileSync(join(RAIZ_APP, arq), "utf8");
    assert.ok(!/ARQUIVOS_CHAVE\s*[:=]\s*["'`][A-Za-z0-9+/_-]{20,}/.test(fonte), `${arq}: chave fixa no codigo`);
  }
});

// ---------------------------------------------------------------------------------------------
// Criterio 3: nenhum caminho de .dados acessivel por URL; rota /arquivos de ponta a ponta
// ---------------------------------------------------------------------------------------------
async function montarServidor(provas = false) {
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  const pastaObjetos = mkdtempSync(join(tmpdir(), "objetos-http-"));
  const servidor = await iniciarServidor(PORTA, { banco, arquivosChave: CHAVE_TESTE, pastaObjetos, provas, auth: { iteracoes: 1000 } });
  const auth = new Autenticacao(banco, { iteracoes: 1000 });
  const estudio = await auth.criarEstudio("Estudio Ficticio HTTP");
  await auth.criarUsuario(estudio, { email: "http.teste@exemplo.test", nome: "Teste Http", senha: "Senha-Ficticia-H-123" });
  const login = await auth.login("http.teste@exemplo.test", "Senha-Ficticia-H-123");
  assert.ok(login.ok);
  const token = (login as { token: string }).token;
  const priv = (sql: string, p: unknown[] = []) => banco.transacaoPrivilegiada((tx) => tx.consultar(sql, p));
  await priv("insert into cliente(id, estudio_id, nome, whatsapp) values ('cli-h', $1, 'Cliente Ficticia', '5511999990001')", [estudio]);
  await priv("insert into ensaio(id, estudio_id, cliente_id, tipo, inicio, fim, duracao_min, local_tipo) values ('ens-h', $1, 'cli-h', 'familia', now(), now() + interval '1 hour', 60, 'estudio')", [estudio]);
  await priv("insert into galeria(id, estudio_id, ensaio_id, cliente_id, titulo, texto_marca) values ('gal-h', $1, 'ens-h', 'cli-h', 'Galeria', 'Cliente Ficticia')", [estudio]);
  await priv("insert into foto(id, estudio_id, galeria_id, nome_exibicao, largura, altura, semente_marca, estado) values ('foto-h', $1, 'gal-h', 'h.jpg', 10, 10, 1, 'pronta')", [estudio]);
  const armazenamento = new ArmazenamentoPasta(pastaObjetos);
  const conteudo = new Uint8Array(2000).map((_, i) => (i * 3) & 255);
  await armazenamento.reservar(uuid(77), 5000);
  const r = await armazenamento.gravar(uuid(77), fluxoDe(conteudo));
  await priv("insert into objeto(id, estudio_id, galeria_id, foto_id, variante, bytes_reservados, bytes, sha256, estado) values ($1, $2, 'gal-h', 'foto-h', 'previa', 5000, $3, $4, 'gravado')", [uuid(77), estudio, r.bytes, r.sha256]);
  return {
    banco, servidor, pastaObjetos, estudio, token, conteudo,
    async encerrar() { await fechar(servidor); await banco.fechar(); rmSync(pastaObjetos, { recursive: true, force: true }); },
  };
}

test("HTTP real: link assinado da fotografa serve a imagem (bytes exatos, cabecalhos); sem cookie ou com 1 caractere alterado: 404", async () => {
  const s = await montarServidor();
  try {
    const chaves = await ChavesLinks.derivar(decodificarChave(CHAVE_TESTE));
    const link = await assinarLink(chaves, { estudioId: s.estudio, galeriaId: "gal-h", objetoId: uuid(77), variante: "previa", tipo: "fotografa", sessaoId: await resumoToken(s.token), validadeSeg: 120 }, new Date());
    const ok = await pedirCru(`/arquivos/${link}`, { cookie: `sessao=${s.token}` });
    assert.equal(ok.status, 200);
    assert.deepEqual(new Uint8Array(ok.corpo), s.conteudo);
    assert.equal(ok.cabecalhos["content-type"], "image/jpeg");
    assert.equal(ok.cabecalhos["x-content-type-options"], "nosniff");
    assert.match(String(ok.cabecalhos["content-security-policy"]), /sandbox/);
    assert.match(String(ok.cabecalhos["cache-control"]), /^private, max-age=\d+$/);
    assert.ok(Number(/max-age=(\d+)/.exec(String(ok.cabecalhos["cache-control"]))![1]) <= 120);
    const sem = await pedirCru(`/arquivos/${link}`);
    assert.equal(sem.status, 404);
    assert.ok(!sem.corpo.equals(Buffer.from(s.conteudo)));
    const i = link.length - 5;
    const adulterado = link.slice(0, i) + (link[i] === "A" ? "B" : "A") + link.slice(i + 1);
    assert.equal((await pedirCru(`/arquivos/${adulterado}`, { cookie: `sessao=${s.token}` })).status, 404);
  } finally { await s.encerrar(); }
});

const CAMINHOS_DADOS = (extra: string[]) => [
  "/.dados", "/.dados/", "/.dados/banco", "/.dados/banco/PG_VERSION", "/.dados/objetos", `/.dados/objetos/${uuid(77)}.bin`, `/.dados/objetos/00/${uuid(77)}.bin`,
  `/.dados/objetos/${uuid(77).slice(0, 2)}/${uuid(77)}.bin`, "/.dados/imagens-sinteticas/sintetica-001.jpg", "/.dados/imagens-sinteticas", "/.env", "/.dados/.gitkeep",
  "/dados/banco", "/objetos", `/objetos/${uuid(77)}`, `/objetos/${uuid(77)}.bin`, `/arquivos/${uuid(77)}`, `/arquivos/${uuid(77)}.bin`, `/arquivos/00/${uuid(77)}.bin`,
  "/arquivos/.dados/banco", "/arquivos/../.dados/banco", "/arquivos/%2e%2e/.dados/banco", "/arquivos/..%2f.dados%2fbanco", "/arquivos/..%5c.dados%5cbanco", "/arquivos/..\\.dados\\banco",
  "/..%2f.dados%2fbanco", "/%2e%2e/.dados/banco", "/%2e%2e%2f%2e%2e%2f.dados/banco", "/.dados%2fbanco", "/.dados%5cbanco", "/%252e%252e/.dados", "/.dados/banco%00", "/.dados::$DATA",
  "/assets/../.dados/banco", "/assets/%2e%2e/.dados/banco", "/assets/fontes/../../.dados/banco", "/src/adaptadores/local/servidor.ts", "/package.json", "/migracoes/0001_papel_app.sql", "/node_modules/",
  ...extra,
];

test("NENHUM caminho de .dados (nem das pastas vizinhas do app) e acessivel por URL: tudo 404/redireciona e nunca devolve o conteudo dos arquivos (provas desligadas)", async () => {
  const s = await montarServidor(false);
  try {
    const marca = s.conteudo;
    const login = `sessao=${s.token}`;
    for (const cookie of [undefined, login]) {
      for (const caminho of CAMINHOS_DADOS([])) {
        const r = await pedirCru(caminho, cookie ? { cookie } : {});
        const rotulo = `${caminho} (${cookie ? "com sessao" : "sem sessao"})`;
        assert.ok(r.status === 404 || r.status === 400 || r.status === 303 || r.status === 200, `${rotulo}: status ${r.status}`);
        // o unico 200 permitido e uma pagina HTML do app (login/inicio via normalizacao do URL), nunca o conteudo de arquivo
        if (r.status === 200) assert.match(String(r.cabecalhos["content-type"]), /^text\/html/, rotulo);
        assert.ok(!r.corpo.includes(Buffer.from(marca.slice(0, 64))), `${rotulo}: devolveu bytes do objeto`);
        assert.ok(!/PG_VERSION|PostgreSQL|-----BEGIN|ARQUIVOS_CHAVE=/.test(r.corpo.toString("latin1")), `${rotulo}: devolveu conteudo de arquivo interno`);
        assert.notEqual(r.cabecalhos["content-type"], "image/jpeg", rotulo);
      }
    }
    // caminhos que ficam sob /.dados, /objetos e /arquivos SEM normalizacao para outra rota: 404 exato
    for (const caminho of ["/.dados", "/.dados/banco", `/.dados/objetos/${uuid(77)}.bin`, `/objetos/${uuid(77)}`, `/arquivos/${uuid(77)}`, `/arquivos/${uuid(77)}.bin`, "/.env", "/arquivos/.dados/banco"]) {
      assert.equal((await pedirCru(caminho)).status, 404, caminho);
      assert.equal((await pedirCru(caminho, { cookie: login })).status, 404, `${caminho} com sessao`);
    }
    // controle: o objeto EXISTE em disco (a negacao nao e por arquivo ausente)
    assert.equal(await new ArmazenamentoPasta(s.pastaObjetos).tamanhoReal(uuid(77)), 2000);
  } finally { await s.encerrar(); }
});

test("com PROVAS=1 (rotas de prova): travessia para .dados continua 404; so os nomes da lista fixa respondem", async () => {
  const s = await montarServidor(true);
  try {
    for (const caminho of ["/provas/p0b/imagens/../../banco", "/provas/p0b/imagens/..%2f..%2fbanco", "/provas/p0b/imagens/%2e%2e", "/provas/p0b/js/../../../package.json",
      "/provas/p0b/imagens/001.jpg", "/provas/p0b/imagens/abc", `/provas/p0b/imagens/${uuid(77)}`, "/provas/p0b/js/..%5c..%5cpackage.json", "/provas/p0b/imagens/001/../../x"]) {
      const r = await pedirCru(caminho, { cookie: `sessao=${s.token}` });
      assert.ok(!/PG_VERSION|"name": "app-fotografos"/.test(r.corpo.toString("latin1")), caminho);
      assert.notEqual(r.status, 500, caminho);
    }
    assert.equal((await pedirCru(`/arquivos/${uuid(77)}`)).status, 404);
  } finally { await s.encerrar(); }
});

test("o servidor so escuta em 127.0.0.1 e o Host estranho e recusado tambem em /arquivos", async () => {
  const s = await montarServidor();
  try {
    const a = s.servidor.address();
    assert.ok(a && typeof a === "object" && a.address === "127.0.0.1" && a.port === PORTA);
    const r = await pedirCru(`/arquivos/${"a".repeat(30)}.${"b".repeat(43)}`, { host: "evil.example:4332" });
    assert.equal(r.status, 421);
  } finally { await s.encerrar(); }
});

test("pasta de objetos padrao fica em app/.dados/objetos (fora do Git)", () => {
  const fonte = readFileSync(join(RAIZ_APP, "src", "adaptadores", "local", "servidor.ts"), "utf8");
  assert.match(fonte, /"\.dados", "objetos"/);
});
