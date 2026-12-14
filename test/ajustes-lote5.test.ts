// TSK-0072: ajustes baixos do Lote 5. Dados ficticios, banco em memoria (e pastas temporarias no sistema para os testes que sobem o servidor/comando).
//  1) servidor valida EXPIRACAO_* ANTES de tocar no banco; 2) arquivo orfao detectado/relatado/apagado; 3) filename* com acento e protecao de cabecalho;
//  4) confirmacao explicita para excluir uma foto (verificada no servidor); 5) trava tecnica da exclusao real sobre dados nao ficticios.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { montarApp } from "./ajuda-app.ts";
import { publicada, type App } from "./ajuda-cliente.ts";
import { excluirComTentativas, resumoOrfaos, varrerOrfaos } from "../src/nucleo/orfaos.ts";
import { executarExpiracoes } from "../src/nucleo/expiracao.ts";
import { dispositionDeDownload, nomeDeDownload, nomeDeDownloadUnicode } from "../src/web/arquivos.ts";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { Autenticacao } from "../src/nucleo/autenticacao.ts";
import { ErroDadosReais, exigirBancoFicticio } from "../src/adaptadores/local/trava-real.ts";

const RAIZ = join(import.meta.dirname, "..");
const CHAVE_TESTE = Buffer.alloc(32, 7).toString("base64"); // chave ficticia de teste

/** Roda um script do app em processo filho (sem rede: so ate a validacao/saida). */
function rodar(script: string, args: string[], env: Record<string, string>): Promise<{ codigo: number | null; saida: string; erro: string }> {
  return new Promise((resolve) => {
    const f = spawn(process.execPath, [join(RAIZ, script), ...args], { env: { ...process.env, ...env }, cwd: RAIZ });
    let saida = "", erro = "";
    f.stdout.on("data", (d) => { saida += d; });
    f.stderr.on("data", (d) => { erro += d; });
    const t = setTimeout(() => f.kill(), 60_000);
    f.on("close", (codigo) => { clearTimeout(t); resolve({ codigo, saida, erro }); });
  });
}

// ------------------------------------------------------------------ item 1
test("item 1: com EXPIRACAO_MODO/INTERVALO/LOTE invalidos o servidor sai com erro SEM tocar no banco (a pasta de dados nem e criada)", async () => {
  for (const [variavel, valor] of [["EXPIRACAO_MODO", "REAL"], ["EXPIRACAO_MODO", "apagar"], ["EXPIRACAO_INTERVALO_MIN", "0"], ["EXPIRACAO_INTERVALO_MIN", "abc"], ["EXPIRACAO_LOTE", "5000"], ["EXPIRACAO_LOTE", "-1"]]) {
    const base = mkdtempSync(join(tmpdir(), "pl-config-"));
    const pasta = join(base, "dados-inexistentes");
    const r = await rodar("src/adaptadores/local/servidor.ts", [], { PORTA: "4341", PASTA_DADOS: pasta, ARQUIVOS_CHAVE: CHAVE_TESTE, [variavel]: valor });
    assert.equal(r.codigo, 1, `${variavel}=${valor} deve sair com erro 1 (saida: ${r.saida} ${r.erro})`);
    assert.match(r.erro, /SERVIDOR NAO INICIADO/);
    assert.match(r.erro, new RegExp(variavel));
    assert.equal(existsSync(pasta), false, `${variavel}=${valor}: nada foi criado em disco (banco nao foi aberto)`);
    assert.deepEqual(readdirSync(base), [], "a pasta temporaria continua vazia");
  }
});

// ------------------------------------------------------------------ item 5
test("item 5: exclusao real recusada em banco com estudio NAO ficticio (servidor e comando); simulacao continua livre; banco ficticio passa", async () => {
  const base = mkdtempSync(join(tmpdir(), "pl-trava-"));
  const dados = join(base, "dados");
  mkdirSync(dados, { recursive: true });
  const banco = await BancoPGlite.abrir(join(dados, "banco"));
  await banco.migrar(lerMigracoes());
  await exigirBancoFicticio(banco); // vazio: passa
  const auth = new Autenticacao(banco, { iteracoes: 1000 });
  const est = await auth.criarEstudio("Estudio-Piloto Ficticio de Teste"); // criado "pelas telas": ficticio = false
  await assert.rejects(() => exigirBancoFicticio(banco), (e: unknown) => e instanceof ErroDadosReais && e.estudiosReais === 1 && /NAO sao ficticios/.test(e.message));
  await banco.fechar();

  const env = { PASTA_DADOS: dados };
  const real = await rodar("src/adaptadores/local/expirar.ts", ["--real"], env);
  assert.equal(real.codigo, 2, `--real recusado (${real.saida} ${real.erro})`);
  assert.match(real.erro, /Exclusao REAL recusada/);
  const realOrfaos = await rodar("src/adaptadores/local/expirar.ts", ["--real", "--orfaos"], env);
  assert.equal(realOrfaos.codigo, 2, "a varredura de orfaos real tambem e travada");
  const sim = await rodar("src/adaptadores/local/expirar.ts", [], env);
  assert.equal(sim.codigo, 0, `simulacao livre (${sim.erro})`);
  assert.match(sim.saida, /modo=simulacao/);
  const simOrfaos = await rodar("src/adaptadores/local/expirar.ts", ["--orfaos"], env);
  assert.equal(simOrfaos.codigo, 0, simOrfaos.erro);
  assert.match(simOrfaos.saida, /\[orfaos\] modo=simulacao/);
  // o servidor com EXPIRACAO_MODO=real no mesmo banco tambem se recusa a iniciar
  const srv = await rodar("src/adaptadores/local/servidor.ts", [], { ...env, PORTA: "4342", ARQUIVOS_CHAVE: CHAVE_TESTE, EXPIRACAO_MODO: "real" });
  assert.equal(srv.codigo, 1, `servidor recusa o modo real (${srv.saida} ${srv.erro})`);
  assert.match(srv.erro, /Exclusao REAL recusada/);

  // marcando o estudio como ficticio (como a semente faz), a exclusao real e aceita
  const b2 = await BancoPGlite.abrir(join(dados, "banco"));
  await b2.transacaoPrivilegiada((tx) => tx.executar("update estudio set ficticio = true where id = $1", [est]));
  await exigirBancoFicticio(b2);
  await b2.fechar();
  const ok = await rodar("src/adaptadores/local/expirar.ts", ["--real"], env);
  assert.equal(ok.codigo, 0, `--real em banco ficticio roda (${ok.erro})`);
  assert.match(ok.saida, /modo=real/);
});

// ------------------------------------------------------------------ item 2
const objetosDe = (app: App, galeriaId: string) => app.priv<{ id: string; estado: string }>("select id, estado from objeto where galeria_id = $1 order by id", [galeriaId]);

/** Faz a exclusao no armazenamento falhar (para as chaves pedidas, ou todas) pelo tempo do callback. */
async function comFalhaNoArmazenamento<T>(app: App, falhar: (chave: string) => boolean, fn: () => Promise<T>): Promise<T> {
  const original = app.armazenamento.excluir.bind(app.armazenamento);
  app.armazenamento.excluir = async (chave: string) => { if (falhar(chave)) throw new Error("falha simulada do armazenamento"); return original(chave); };
  try { return await fn(); } finally { app.armazenamento.excluir = original; }
}

test("item 2: excluirComTentativas repete; falha passageira nao deixa orfao; falha permanente devolve false", async () => {
  const app = await montarApp();
  let chamadas = 0;
  const fake = { ...app.armazenamento, excluir: async () => { chamadas++; if (chamadas < 3) throw new Error("falha"); return true; } } as unknown as typeof app.armazenamento;
  assert.equal(await excluirComTentativas(fake, "00000000-0000-4000-8000-000000000001", 3, 1), true);
  assert.equal(chamadas, 3);
  const sempre = { excluir: async () => { throw new Error("falha"); } } as unknown as typeof app.armazenamento;
  assert.equal(await excluirComTentativas(sempre, "00000000-0000-4000-8000-000000000001", 3, 1), false);
});

test("item 2: excluir foto com o armazenamento falhando deixa orfao; a varredura RELATA (simulacao) e depois APAGA (real) so o orfao; idempotente", async () => {
  const app = await montarApp();
  const a = await publicada(app, { fotos: 2, nome: "Mariana Souza", prefixo: "A" });
  const b = await publicada(app, { fotos: 1, nome: "Bruna Lima", prefixo: "B", cookie: app.cookieB });
  const antes = await objetosDe(app, a.galeriaId);
  assert.equal(antes.length, 6);
  // 1) uma falha PASSAGEIRA (1 vez) e absorvida pelas novas tentativas: nada sobra
  let n = 0;
  const r1 = await comFalhaNoArmazenamento(app, () => ++n === 1, () => app.pedirCru(`/galerias/${a.galeriaId}/fotos/${a.fotos[0]}/excluir`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: JSON.stringify({ confirmar: true }) }));
  assert.equal(r1.status, 200);
  assert.equal((await varrerOrfaos(app.banco, app.armazenamento)).orfaos.length, 0, "falha passageira: nenhum orfao");
  // 2) falha PERMANENTE: a linha ja esta 'excluido' e o arquivo sobra
  const r2 = await comFalhaNoArmazenamento(app, () => true, () => app.pedirCru(`/galerias/${a.galeriaId}/fotos/${a.fotos[1]}/excluir`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: JSON.stringify({ confirmar: true }) }));
  assert.equal(r2.status, 200, "o banco manda: a foto foi excluida mesmo com o armazenamento falhando");
  const daFoto = (await app.priv<{ id: string }>("select id from objeto where foto_id = $1", [a.fotos[1]])).map((o) => o.id).sort();
  assert.equal(daFoto.length, 3);
  for (const id of daFoto) assert.ok(await app.armazenamento.ler(id), "arquivo ainda no armazenamento (orfao)");
  // simulacao: relata, nao apaga
  const sim = await varrerOrfaos(app.banco, app.armazenamento);
  assert.equal(sim.modo, "simulacao");
  assert.deepEqual(sim.orfaos.map((o) => o.objetoId).sort(), daFoto);
  assert.ok(sim.orfaos.every((o) => o.estudioId === app.estudioA && o.bytes > 0));
  assert.equal(sim.apagados, 0);
  assert.match(resumoOrfaos(sim), /3 arquivo\(s\) orfao\(s\).*seriam apagados/);
  for (const id of daFoto) assert.ok(await app.armazenamento.ler(id), "simulacao nao apaga");
  // real: apaga so os orfaos; as fotos vivas (A e B) ficam intactas
  const real = await varrerOrfaos(app.banco, app.armazenamento, { modo: "real" });
  assert.equal(real.apagados, 3);
  assert.equal(real.falhas, 0);
  for (const id of daFoto) assert.equal(await app.armazenamento.ler(id), null);
  const vivos = (await app.priv<{ id: string }>("select id from objeto where estado = 'gravado'")).map((o) => o.id);
  assert.equal(vivos.length, 3, "sobrou so a foto de B (as 2 de A foram excluidas); todas intactas");
  for (const id of vivos) assert.ok(await app.armazenamento.ler(id), "objeto vivo intacto");
  void b;
  // idempotente
  const de_novo = await varrerOrfaos(app.banco, app.armazenamento, { modo: "real" });
  assert.equal(de_novo.orfaos.length, 0);
  assert.equal(de_novo.apagados, 0);
});

test("item 2: expiracao real com falha no armazenamento conta a falha e a varredura acha o orfao; orfao de OUTRO estudio e relatado com o estudio certo", async () => {
  const app = await montarApp();
  const b = await publicada(app, { fotos: 1, nome: "Bruna Lima", prefixo: "B", cookie: app.cookieB });
  const T0 = new Date("2027-04-01T12:00:00.000Z");
  await app.priv("update galeria set entrega_expira_em = null, previas_expira_em = $2 where id = $1", [b.galeriaId, new Date(T0.getTime() - 86_400_000).toISOString()]);
  const rel = await comFalhaNoArmazenamento(app, () => true, () => executarExpiracoes(app.banco, app.armazenamento, T0, { modo: "real" }));
  assert.ok(rel.falhasArmazenamento >= 2, `falhas contadas (${rel.falhasArmazenamento})`);
  const achados = await varrerOrfaos(app.banco, app.armazenamento);
  assert.ok(achados.orfaos.length >= 2);
  assert.ok(achados.orfaos.every((o) => o.estudioId === app.estudioB), "o orfao e do estudio B");
  const feito = await varrerOrfaos(app.banco, app.armazenamento, { modo: "real" });
  assert.equal(feito.falhas, 0);
  assert.equal((await varrerOrfaos(app.banco, app.armazenamento)).orfaos.length, 0);
  await assert.rejects(() => varrerOrfaos(app.banco, app.armazenamento, { modo: "REAL" as never }), /modo da varredura/);
});

// ------------------------------------------------------------------ item 3
test("item 3: filename* (RFC 5987) com acento; filename ASCII de reserva; sem injecao de cabecalho (CRLF, aspas, RLO, caminho)", () => {
  const d = dispositionDeDownload("ñandú ção.JPG");
  assert.equal(nomeDeDownload("ñandú ção.JPG"), "nandu_cao.jpg", "reserva ASCII legivel");
  assert.equal(nomeDeDownloadUnicode("ñandú ção.JPG"), "ñandú ção.jpg");
  assert.equal(d, `attachment; filename="nandu_cao.jpg"; filename*=UTF-8''%C3%B1and%C3%BA%20%C3%A7%C3%A3o.jpg`);
  assert.equal(decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(d)![1]), "ñandú ção.jpg");
  const hostis: Array<[string, string]> = [
    ["a\r\nSet-Cookie: x=1.jpg", "CRLF"],
    ['a"; filename="evil.exe', "aspas"],
    ["foto‮gpj.exe.jpg", "RLO U+202E"],
    ["‭abc⁦def⁩‏.jpg", "LRO/isolados/marca"],
    ["..\\..\\windows\\sistema.jpg", "caminho do Windows"],
    ["../../etc/passwd", "caminho"],
    ["a b c\u0000d.jpg", "separadores de linha e NUL"],
    ["x;y=z*'\"()%0d%0a.jpg", "pontuacao de cabecalho"],
    ["\uD800solto.jpg", "substituto isolado"],
    ["\u{1F4F7}".repeat(100) + ".jpg", "emoji longo"],
  ];
  for (const [nome, rotulo] of hostis) {
    const v = dispositionDeDownload(nome);
    assert.doesNotThrow(() => new Headers({ "content-disposition": v }), `${rotulo}: cabecalho valido`);
    assert.match(v, /^attachment; filename="[A-Za-z0-9._-]+\.jpg"; filename\*=UTF-8''[A-Za-z0-9%._-]+$/, `${rotulo}: so caracteres seguros, uma unica linha`);
    assert.doesNotMatch(v, /[\r\n\u202A-\u202E\u2066-\u2069\u2028\u2029\0]/, `${rotulo}: sem controle/RLO cru`);
    const decodificado = decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(v)![1]);
    assert.doesNotMatch(decodificado, /[\p{Cc}\p{Cf}\u2028\u2029"\\/]/u, `${rotulo}: o nome decodificado nao tem controle, direcao de texto, aspas nem barra`);
    assert.equal((v.match(/filename=/g) ?? []).length, 1, `${rotulo}: um so filename (aspas nao abriram outro parametro)`);
    assert.ok(decodificado.endsWith(".jpg"));
  }
  assert.equal(nomeDeDownload("a\r\nSet-Cookie: x=1.jpg"), "aSet-Cookie__x_1.jpg");
  assert.equal(nomeDeDownload(null), "foto.jpg");
  assert.equal(nomeDeDownload("‮"), "foto.jpg");
});

// ------------------------------------------------------------------ item 4
test("item 4: excluir foto exige confirmacao explicita no SERVIDOR (JSON e formulario); sem ela nada e apagado; outro estudio continua 404", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 2, nome: "Mariana Souza", prefixo: "X" });
  const url = `/galerias/${g.galeriaId}/fotos/${g.fotos[0]}/excluir`;
  const json = (corpo: string, cookie = app.cookieA) => app.pedirCru(url, { metodo: "POST", cookie, tipo: "application/json", corpo });
  const form = (campos: Record<string, string>, cookie = app.cookieA) => app.pedir(url, { metodo: "POST", cookie, campos });
  const gravados = async () => (await app.priv<{ n: number }>("select count(*)::int as n from objeto where estado = 'gravado'"))[0].n;
  assert.equal(await gravados(), 6);
  // sem confirmacao (varias formas): 400/redirect de erro, nada muda
  for (const corpo of ["{}", '{"confirmar":false}', '{"confirmar":"true"}', '{"confirmar":1}', "[]", "null", "nao-e-json"]) {
    const r = await json(corpo);
    assert.equal(r.status, 400, `JSON ${corpo}`);
    assert.equal((await r.json()).erro, "confirmacao_necessaria");
  }
  for (const campos of [{}, { confirmar: "" }, { confirmar: "nao" }, { confirmar: "on" }, { confirmar: "SIM" }]) {
    const r = await form(campos);
    assert.equal(r.status, 303, `formulario ${JSON.stringify(campos)}`);
    assert.match(r.headers.get("location") ?? "", /entrega\?erro=foto-sem-confirmacao$/);
  }
  assert.equal(await gravados(), 6, "nada foi apagado sem confirmacao");
  assert.equal((await app.priv("select 1 from foto where id = $1 and estado = 'pronta'", [g.fotos[0]])).length, 1);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from auditoria where acao = 'foto_excluida'"))[0].n, 0);
  // a tela mostra o erro e a caixa de confirmacao
  const pagina = await (await app.pedir(`/galerias/${g.galeriaId}/entrega?erro=foto-sem-confirmacao`, { cookie: app.cookieA })).text();
  assert.match(pagina, /NÃO foi excluída/);
  assert.match(pagina, /name="confirmar" value="sim" required/);
  const proto = await (await app.pedir(`/galerias/${g.galeriaId}/entrega?erro=__proto__&ok=constructor`, { cookie: app.cookieA })).text();
  assert.doesNotMatch(proto, /function|\[object/);
  // outro estudio: 404 com ou sem confirmacao (nao vaza existencia nem exige confirmacao)
  assert.equal((await json("{}", app.cookieB)).status, 404);
  assert.equal((await json('{"confirmar":true}', app.cookieB)).status, 404);
  assert.equal((await form({ confirmar: "sim" }, app.cookieB)).status, 404);
  assert.equal(await gravados(), 6);
  // com confirmacao: formulario (redirect ok) e JSON (200)
  const ok = await form({ confirmar: "sim" });
  assert.equal(ok.status, 303);
  assert.match(ok.headers.get("location") ?? "", /entrega\?ok=foto-excluida$/);
  assert.equal(await gravados(), 3);
  const de_novo = await form({ confirmar: "sim" });
  assert.match(de_novo.headers.get("location") ?? "", /erro=foto-ja-excluida$/);
  const r2 = await app.pedirCru(`/galerias/${g.galeriaId}/fotos/${g.fotos[1]}/excluir`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: '{"confirmar":true}' });
  assert.equal(r2.status, 200);
  assert.equal(await gravados(), 0);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from auditoria where acao = 'foto_excluida'"))[0].n, 2);
});
