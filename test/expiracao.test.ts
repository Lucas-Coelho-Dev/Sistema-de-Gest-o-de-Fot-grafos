// G13 (TSK-0065): expiracao e exclusao por prazo. Relogio injetado (executarExpiracoes(agora)), banco real (PGlite), 2 estudios, armazenamento em MEMORIA.
// A exclusao REAL roda SO aqui, com dados ficticios em memoria; o temporizador do servidor so relata (modo simulacao por padrao).
// Verificacao adversarial: nunca toca outra galeria nem outro estudio; idempotente; cota devolvida; historico de acessos e galeria preservados.
import test from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { abrirSessao, api, gerarLink, publicada, type App } from "./ajuda-cliente.ts";
import { reservarHttp } from "./ajuda-galeria.ts";
import { trioDeFoto } from "./jpeg-sintetico.ts";
import { avisosDePrazo } from "../src/nucleo/expiracao.ts";
import { executarExpiracoes, validarOpcoes } from "../src/nucleo/expiracao.ts";
import { CONFIG_EXPIRACAO_PADRAO, iniciarTemporizadorExpiracao, lerConfigExpiracao } from "../src/adaptadores/local/expiracao-temporizador.ts";

const DIA = 86_400_000;
const T0 = new Date("2027-04-01T12:00:00.000Z");
const mais = (d: Date, ms: number) => new Date(d.getTime() + ms);
const POR_FOTO = 3000 + 2000 + 900; // alta + previa + miniatura (tamanhos padrao de trioDeFoto)

const cota = async (app: App, estudio: string) => (await app.priv<{ usado: number; reservado: number }>("select usado_bytes::int as usado, reservado_bytes::int as reservado from cota_estudio where estudio_id = $1", [estudio]))[0];
const prazos = (app: App, galeriaId: string, entrega: Date | null, previas: Date) =>
  app.priv("update galeria set entrega_expira_em = $2, previas_expira_em = $3 where id = $1", [galeriaId, entrega?.toISOString() ?? null, previas.toISOString()]);
const estados = (app: App) => app.priv<{ galeria_id: string; variante: string; estado: string }>("select galeria_id, variante, estado from objeto order by id");
const vivos = async (app: App, galeriaId: string, variante?: string) => (await app.priv<{ id: string }>("select id from objeto where galeria_id = $1 and estado = 'gravado' and ($2::text is null or variante = $2) order by id", [galeriaId, variante ?? null])).map((o) => o.id);

async function cenarioDois() {
  const app = await montarApp();
  const a1 = await publicada(app, { fotos: 3, nome: "Mariana Souza", data: "2027-03-10", prefixo: "A1" });
  const a2 = await publicada(app, { fotos: 2, nome: "Helena Prado", data: "2027-03-12", prefixo: "A2" });
  const b1 = await publicada(app, { fotos: 2, nome: "Bruna Lima", data: "2027-03-14", prefixo: "B1", cookie: app.cookieB });
  // tudo vence MUITO depois, exceto o que cada teste mexer
  for (const g of [a1, a2, b1]) await prazos(app, g.galeriaId, mais(T0, 60 * DIA), mais(T0, 90 * DIA));
  return { app, a1, a2, b1 };
}

test("MODO SIMULACAO e o padrao: relata o que apagaria e NAO apaga nem altera nada (banco, cota, arquivos, auditoria)", async () => {
  const { app, a1, a2, b1 } = await cenarioDois();
  await prazos(app, a1.galeriaId, mais(T0, 1 * DIA), mais(T0, 5 * DIA));
  const antes = { obj: JSON.stringify(await estados(app)), cotaA: await cota(app, app.estudioA), aud: (await app.priv<{ n: number }>("select count(*)::int as n from auditoria"))[0].n, ids: await vivos(app, a1.galeriaId) };
  const r = await executarExpiracoes(app.banco, app.armazenamento, mais(T0, 10 * DIA)); // SEM opcoes: simulacao
  assert.equal(r.modo, "simulacao");
  assert.equal(r.altaApagada, 3);
  assert.equal(r.previasApagadas, 6);
  assert.equal(r.bytesLiberados, 3 * POR_FOTO);
  assert.deepEqual(r.galerias.map((g) => [g.galeriaId, g.alta, g.previas]), [[a1.galeriaId, 3, 6]]);
  assert.equal(JSON.stringify(await estados(app)), antes.obj);
  assert.deepEqual(await cota(app, app.estudioA), antes.cotaA);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from auditoria"))[0].n, antes.aud, "simulacao nao grava auditoria");
  for (const id of antes.ids) assert.ok(await app.armazenamento.ler(id), "arquivo intacto");
  // modo invalido nunca vira "real" por engano
  await assert.rejects(() => executarExpiracoes(app.banco, app.armazenamento, T0, { modo: "REAL" as never }), /modo da expiracao/);
  await assert.rejects(() => executarExpiracoes(app.banco, app.armazenamento, T0, { modo: "apagar" as never }), /modo da expiracao/);
  assert.throws(() => validarOpcoes({ tamanhoLote: 0 }), /tamanhoLote/);
  assert.throws(() => validarOpcoes({ tamanhoLote: 1001 }), /tamanhoLote/);
  assert.throws(() => validarOpcoes({ tamanhoLote: 1.5 }), /tamanhoLote/);
  void a2; void b1;
});

test("REAL: a alta some no dia certo e as previas no dia certo; cota devolvida; galeria, fotos (linhas) e historico de acessos ficam; cada exclusao na auditoria", async () => {
  const { app, a1, a2, b1 } = await cenarioDois();
  const l = await gerarLink(app, a1.galeriaId);
  const cookie = await abrirSessao(app, l);
  await api(app, "eventos", { metodo: "POST", cookie, corpo: { tipo: "viu_galeria" } });
  const acessosAntes = (await app.priv<{ n: number }>("select count(*)::int as n from acesso_galeria where galeria_id = $1", [a1.galeriaId]))[0].n;
  assert.ok(acessosAntes >= 2);
  const entrega = mais(T0, 2 * DIA), previas = mais(T0, 4 * DIA);
  await prazos(app, a1.galeriaId, entrega, previas);
  const cotaIni = await cota(app, app.estudioA);
  const altas = await vivos(app, a1.galeriaId, "alta");
  const previasEMiniaturas = (await vivos(app, a1.galeriaId)).filter((id) => !altas.includes(id));
  assert.equal(altas.length, 3);
  assert.equal(previasEMiniaturas.length, 6);

  // 1 h ANTES do fim da entrega: nada
  let r = await executarExpiracoes(app.banco, app.armazenamento, mais(entrega, -3_600_000), { modo: "real" });
  assert.equal(r.altaApagada + r.previasApagadas, 0);
  assert.equal((await vivos(app, a1.galeriaId)).length, 9);
  // 1 h DEPOIS: so a alta (3 arquivos); as previas continuam
  r = await executarExpiracoes(app.banco, app.armazenamento, mais(entrega, 3_600_000), { modo: "real" });
  assert.equal(r.modo, "real");
  assert.equal(r.altaApagada, 3);
  assert.equal(r.previasApagadas, 0);
  assert.deepEqual((await vivos(app, a1.galeriaId)).sort(), previasEMiniaturas.sort());
  for (const id of altas) assert.equal(await app.armazenamento.ler(id), null, "alta apagada do armazenamento");
  for (const id of previasEMiniaturas) assert.ok(await app.armazenamento.ler(id), "previa ainda guardada");
  assert.equal((await cota(app, app.estudioA)).usado, cotaIni.usado - 3 * 3000, "cota devolvida (so a alta)");
  // fotos seguem 'pronta' (ainda tem previa); a cliente ainda ve as previas
  assert.equal((await app.priv("select 1 from foto where galeria_id = $1 and estado = 'pronta'", [a1.galeriaId])).length, 3);
  // (as sessoes da cliente com validade anterior ao relogio simulado tambem foram varridas: aqui o relogio avancou meses)
  // idempotente: repetir nao apaga nem devolve de novo
  r = await executarExpiracoes(app.banco, app.armazenamento, mais(entrega, 3_600_000), { modo: "real" });
  assert.equal(r.altaApagada + r.previasApagadas, 0);
  assert.equal((await cota(app, app.estudioA)).usado, cotaIni.usado - 3 * 3000);
  // depois do fim das previas: previas e miniaturas; fotos viram 'excluida'; links vencem junto
  r = await executarExpiracoes(app.banco, app.armazenamento, mais(previas, 3_600_000), { modo: "real" });
  assert.equal(r.previasApagadas, 6);
  assert.equal(r.linksCancelados, 1);
  assert.equal((await vivos(app, a1.galeriaId)).length, 0);
  for (const id of previasEMiniaturas) assert.equal(await app.armazenamento.ler(id), null);
  assert.equal((await cota(app, app.estudioA)).usado, cotaIni.usado - 3 * POR_FOTO, "cota volta ao que era antes das fotos");
  assert.equal((await app.priv("select 1 from foto where galeria_id = $1 and estado = 'excluida'", [a1.galeriaId])).length, 3);
  assert.equal((await app.priv("select 1 from galeria_link where galeria_id = $1 and revogado_em is null", [a1.galeriaId])).length, 0, "link cancelado junto");
  assert.equal((await app.priv("select 1 from sessao_cliente where galeria_id = $1", [a1.galeriaId])).length, 0, "sessoes derrubadas");
  assert.equal((await api(app, "galeria", { cookie })).status, 401, "a cliente ja nao entra");
  // galeria e historico preservados
  assert.equal((await app.priv("select 1 from galeria where id = $1", [a1.galeriaId])).length, 1);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from acesso_galeria where galeria_id = $1", [a1.galeriaId]))[0].n, acessosAntes);
  assert.equal((await app.priv("select 1 from foto where galeria_id = $1", [a1.galeriaId])).length, 3, "linhas das fotos ficam");
  // auditoria: UMA linha por arquivo apagado (9), sem usuario (automatica), com o motivo
  const aud = await app.priv<{ usuario_id: string | null; detalhes: { variante: string; motivo: string } }>("select usuario_id, detalhes from auditoria where acao = 'expiracao_objeto_excluido' and entidade_id = $1", [a1.galeriaId]);
  assert.equal(aud.length, 9);
  assert.ok(aud.every((x) => x.usuario_id === null));
  assert.equal(aud.filter((x) => x.detalhes.motivo === "prazo_entrega" && x.detalhes.variante === "alta").length, 3);
  assert.equal(aud.filter((x) => x.detalhes.motivo === "prazo_previas").length, 6);
  assert.match(await (await app.pedir("/auditoria?pagina=1", { cookie: app.cookieA })).text(), /Arquivo apagado pelo prazo/);
  // a outra galeria do estudio e o outro estudio nao foram tocados
  assert.equal((await vivos(app, a2.galeriaId)).length, 6);
  assert.equal((await vivos(app, b1.galeriaId)).length, 6);
});

test("adversarial: NUNCA toca outra galeria nem outro estudio (so os ids da galeria vencida chegam ao armazenamento), mesmo com os dois estudios vencidos de uma vez", async () => {
  const { app, a1, a2, b1 } = await cenarioDois();
  await prazos(app, a1.galeriaId, mais(T0, 1 * DIA), mais(T0, 3 * DIA));
  const intocados = [...(await vivos(app, a2.galeriaId)), ...(await vivos(app, b1.galeriaId))];
  const apagados: string[] = [];
  const espiao = new Proxy(app.armazenamento, { get: (alvo, p, rec) => p === "excluir" ? async (c: string) => { apagados.push(c); return alvo.excluir(c); } : Reflect.get(alvo, p, rec) });
  const deA1 = await vivos(app, a1.galeriaId);
  await executarExpiracoes(app.banco, espiao, mais(T0, 10 * DIA), { modo: "real" });
  assert.deepEqual(apagados.sort(), deA1.sort(), "so os arquivos da galeria vencida");
  for (const id of intocados) assert.ok(await app.armazenamento.ler(id));
  assert.deepEqual(await cota(app, app.estudioB), { usado: 2 * POR_FOTO, reservado: 0 }, "cota de B intacta");
  // agora vencem A2 (estudio A) e B1 (estudio B) JUNTOS: cada estudio perde so o seu, e a cota de cada um volta so a sua parte
  await prazos(app, a2.galeriaId, mais(T0, 1 * DIA), mais(T0, 3 * DIA));
  await prazos(app, b1.galeriaId, mais(T0, 1 * DIA), mais(T0, 3 * DIA));
  const r = await executarExpiracoes(app.banco, app.armazenamento, mais(T0, 10 * DIA), { modo: "real" });
  assert.equal(r.altaApagada, 4);
  assert.deepEqual(await cota(app, app.estudioA), { usado: 0, reservado: 0 });
  assert.deepEqual(await cota(app, app.estudioB), { usado: 0, reservado: 0 });
  const audA = await app.priv<{ estudio_id: string; entidade_id: string }>("select estudio_id, entidade_id from auditoria where acao = 'expiracao_objeto_excluido'");
  const galeriasDe = new Map([[a1.galeriaId, app.estudioA], [a2.galeriaId, app.estudioA], [b1.galeriaId, app.estudioB]]);
  assert.ok(audA.every((x) => galeriasDe.get(x.entidade_id) === x.estudio_id), "cada auditoria no estudio dono da galeria");
  // a RLS: a sessao de banco de B nem enxerga os objetos de A (a exclusao roda sempre dentro de comEstudio)
  assert.equal((await app.banco.comEstudio(app.estudioB, (tx) => tx.consultar("select id from objeto where galeria_id = $1", [a1.galeriaId]))).length, 0);
});

test("lotes de tamanho configuravel: cada lote e uma transacao; maxLotes limita a rodada e o resto fica para a proxima; resultado final igual", async () => {
  const { app, a1 } = await cenarioDois();
  await prazos(app, a1.galeriaId, mais(T0, 1 * DIA), mais(T0, 3 * DIA));
  const agora = mais(T0, 10 * DIA);
  let r = await executarExpiracoes(app.banco, app.armazenamento, agora, { modo: "simulacao", tamanhoLote: 4 });
  assert.equal(r.lotes, Math.ceil(9 / 4));
  r = await executarExpiracoes(app.banco, app.armazenamento, agora, { modo: "real", tamanhoLote: 2, maxLotes: 2 });
  assert.equal(r.altaApagada + r.previasApagadas, 4, "2 lotes de 2");
  assert.equal(r.lotes, 2);
  assert.equal((await vivos(app, a1.galeriaId)).length, 5);
  r = await executarExpiracoes(app.banco, app.armazenamento, agora, { modo: "real", tamanhoLote: 2 });
  assert.equal(r.altaApagada + r.previasApagadas, 5);
  assert.equal((await vivos(app, a1.galeriaId)).length, 0);
  r = await executarExpiracoes(app.banco, app.armazenamento, agora, { modo: "real", tamanhoLote: 2 });
  assert.equal(r.altaApagada + r.previasApagadas + r.reservasAbandonadas + r.sessoesVencidas + r.linksCancelados, 0, "terceira rodada: nada");
});

test("varredura global: reservas de envio abandonadas (mais de 2 h) em TODOS os estudios devolvem a reserva; as recentes ficam; substituicao abandonada tambem", async () => {
  const { app, a1, b1 } = await cenarioDois();
  const trio = trioDeFoto(50);
  const reservar = async (g: { galeriaId: string }, cookie: string) => {
    const r = await reservarHttp(app, cookie, g.galeriaId, trio, 50);
    assert.equal(r.status, 201);
    return (r.json as { foto: { id: string } }).foto.id;
  };
  const velhaA = await reservar(a1, app.cookieA);
  const novaA = await reservar(a1, app.cookieA);
  const velhaB = await reservar(b1, app.cookieB);
  const reservaPorFoto = trio.alta.length + trio.previa.length + trio.miniatura.length;
  // uma substituicao de alta que ficou pela metade
  const s = await app.pedirCru(`/galerias/${a1.galeriaId}/fotos/${a1.fotos[0]}/substituir-alta`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: JSON.stringify({ bytes: 700 }) });
  assert.equal(s.status, 201);
  const antesA = await cota(app, app.estudioA);
  assert.equal(antesA.reservado, 2 * reservaPorFoto + 700);
  await app.priv("update foto set criado_em = now() - interval '3 hours' where id = any($1::text[])", [[velhaA, velhaB]]);
  await app.priv("update objeto set criado_em = now() - interval '3 hours' where substitui_id is not null");
  // simulacao: relata e nao mexe
  let r = await executarExpiracoes(app.banco, app.armazenamento, new Date());
  assert.equal(r.reservasAbandonadas, 2);
  assert.equal(r.substituicoesAbandonadas, 1);
  assert.equal((await cota(app, app.estudioA)).reservado, antesA.reservado);
  // real
  r = await executarExpiracoes(app.banco, app.armazenamento, new Date(), { modo: "real" });
  assert.equal(r.reservasAbandonadas, 2);
  assert.equal(r.substituicoesAbandonadas, 1);
  assert.deepEqual(await cota(app, app.estudioA), { usado: antesA.usado, reservado: reservaPorFoto }, "so a reserva recente de A continua");
  assert.deepEqual(await cota(app, app.estudioB), { usado: 2 * POR_FOTO, reservado: 0 });
  const f = await app.priv<{ id: string; estado: string }>("select id, estado from foto where id = any($1::text[])", [[velhaA, novaA, velhaB]]);
  assert.deepEqual(Object.fromEntries(f.map((x) => [x.id, x.estado])), { [velhaA]: "falhou", [novaA]: "enviando", [velhaB]: "falhou" });
  assert.equal((await app.priv("select 1 from objeto where substitui_id is not null and estado = 'reservado'")).length, 0);
  assert.equal((await app.priv("select 1 from objeto where foto_id = $1 and variante = 'alta' and estado = 'gravado'", [a1.fotos[0]])).length, 1, "a alta antiga segue guardada");
  // idempotente
  r = await executarExpiracoes(app.banco, app.armazenamento, new Date(), { modo: "real" });
  assert.equal(r.reservasAbandonadas + r.substituicoesAbandonadas, 0);
  assert.equal((await app.priv("select 1 from auditoria where acao = 'expiracao_envio_abandonado'")).length, 3);
});

test("varredura global: sessoes da cliente vencidas somem (so as vencidas, de qualquer estudio); simulacao so conta; lotes", async () => {
  const { app, a1, b1 } = await cenarioDois();
  const la = await gerarLink(app, a1.galeriaId);
  const lb = await gerarLink(app, b1.galeriaId, app.cookieB);
  for (let i = 0; i < 3; i++) await abrirSessao(app, la);
  for (let i = 0; i < 2; i++) await abrirSessao(app, lb);
  assert.equal((await app.priv("select 1 from sessao_cliente")).length, 5);
  await app.priv("update sessao_cliente set expira_em = now() - interval '1 hour' where id in (select id from sessao_cliente order by id limit 3)");
  const vencidas = (await app.priv<{ n: number }>("select count(*)::int as n from sessao_cliente where expira_em < now()"))[0].n;
  assert.equal(vencidas, 3);
  let r = await executarExpiracoes(app.banco, app.armazenamento, new Date());
  assert.equal(r.sessoesVencidas, 3);
  assert.equal((await app.priv("select 1 from sessao_cliente")).length, 5, "simulacao nao apaga");
  r = await executarExpiracoes(app.banco, app.armazenamento, new Date(), { modo: "real", tamanhoLote: 2 });
  assert.equal(r.sessoesVencidas, 3);
  const resto = await app.priv<{ vencida: boolean }>("select expira_em < now() as vencida from sessao_cliente");
  assert.equal(resto.length, 2);
  assert.ok(resto.every((s) => !s.vencida), "as sessoes vivas ficam");
  assert.equal((await executarExpiracoes(app.banco, app.armazenamento, new Date(), { modo: "real" })).sessoesVencidas, 0);
});

test("avisos de 7 e 2 dias no Inicio da fotografa: so do proprio estudio, urgente ate 2 dias, alta e previas", async () => {
  let agora = T0;
  const app = await montarApp({ agora: () => agora });
  const a1 = await publicada(app, { fotos: 1, nome: "Mariana Souza", data: "2027-03-10", prefixo: "A1" });
  const a2 = await publicada(app, { fotos: 1, nome: "Helena Prado", data: "2027-03-12", prefixo: "A2" });
  const a3 = await publicada(app, { fotos: 1, nome: "Rita Alves", data: "2027-03-13", prefixo: "A3" });
  const b1 = await publicada(app, { fotos: 1, nome: "Bruna Lima", data: "2027-03-14", prefixo: "B1", cookie: app.cookieB });
  await prazos(app, a1.galeriaId, mais(T0, 6.2 * DIA), mais(T0, 30 * DIA)); // 7 dias (aviso)
  await prazos(app, a2.galeriaId, mais(T0, 1.5 * DIA), mais(T0, 30 * DIA)); // 2 dias (urgente)
  await prazos(app, a3.galeriaId, mais(T0, 10 * DIA), mais(T0, 12 * DIA)); // fora da janela
  await prazos(app, b1.galeriaId, mais(T0, 1 * DIA), mais(T0, 30 * DIA)); // outro estudio
  const av = await avisosDePrazo(app.banco, app.estudioA, T0);
  assert.deepEqual(av.map((a) => [a.clienteNome, a.tipo, a.dias, a.urgente]), [["Helena Prado", "alta", 2, true], ["Mariana Souza", "alta", 7, false]]);
  // previas na janela tambem avisam
  await prazos(app, a3.galeriaId, null, mais(T0, 3 * DIA));
  const av2 = await avisosDePrazo(app.banco, app.estudioA, T0);
  assert.deepEqual(av2.map((a) => [a.clienteNome, a.tipo, a.dias]), [["Helena Prado", "alta", 2], ["Rita Alves", "previas", 3], ["Mariana Souza", "alta", 7]]);
  // sem arquivo guardado (ja apagado) nao avisa
  await app.priv("update objeto set estado = 'excluido' where galeria_id = $1 and variante = 'alta'", [a1.galeriaId]);
  assert.ok(!(await avisosDePrazo(app.banco, app.estudioA, T0)).some((a) => a.clienteNome === "Mariana Souza"));
  // tela de Inicio (relogio simulado): A ve os seus; B ve so o dele
  const inicioA = await (await app.pedir("/inicio", { cookie: app.cookieA })).text();
  assert.match(inicioA, /Arquivos que vão sair do ar/);
  assert.match(inicioA, /Helena Prado/);
  assert.match(inicioA, /Urgente: 2 dias ou menos/);
  assert.match(inicioA, /Aviso: 7 dias/);
  assert.ok(!inicioA.includes("Bruna Lima"));
  const inicioB = await (await app.pedir("/inicio", { cookie: app.cookieB })).text();
  assert.match(inicioB, /Bruna Lima/);
  assert.ok(!inicioB.includes("Helena Prado"));
  agora = mais(T0, 40 * DIA);
  assert.ok(!(await (await app.pedir("/inicio", { cookie: app.cookieA })).text()).includes("Arquivos que vão sair do ar"), "sem prazo na janela, sem aviso");
});

test("cota: excluir UMA foto e excluir a GALERIA pela fotografa devolve o espaco (pendencia da G04); confirmacao pelo nome; outro estudio nao exclui", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 3, nome: "Mariana Souza", prefixo: "X" });
  const l = await gerarLink(app, g.galeriaId);
  const cookie = await abrirSessao(app, l);
  assert.deepEqual(await cota(app, app.estudioA), { usado: 3 * POR_FOTO, reservado: 0 });
  const ids = await vivos(app, g.galeriaId);
  const excluir = (f: string, c = app.cookieA) => app.pedirCru(`/galerias/${g.galeriaId}/fotos/${f}/excluir`, { metodo: "POST", cookie: c, tipo: "application/json", corpo: '{"confirmar":true}' });
  assert.equal((await excluir(g.fotos[0], app.cookieB)).status, 404);
  assert.equal((await excluir(g.fotos[0])).status, 200);
  assert.deepEqual(await cota(app, app.estudioA), { usado: 2 * POR_FOTO, reservado: 0 });
  assert.equal((await excluir(g.fotos[0])).status, 409, "ja excluida");
  assert.equal((await app.priv("select 1 from foto where id = $1 and estado = 'excluida' and not entregue", [g.fotos[0]])).length, 1);
  assert.equal((await vivos(app, g.galeriaId)).length, ids.length - 3);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from auditoria where acao = 'foto_excluida'"))[0].n, 1);
  assert.equal((await api(app, "fotos", { cookie })).json.total, 2, "a cliente deixa de ver a foto excluida");
  // reserva em andamento tambem volta
  const trio = trioDeFoto(60);
  assert.equal((await reservarHttp(app, app.cookieA, g.galeriaId, trio, 60)).status, 201);
  assert.ok((await cota(app, app.estudioA)).reservado > 0);
  // galeria: nome errado nao exclui; B nao exclui; certo exclui tudo
  const post = (c: string, nome: string) => app.pedir(`/galerias/${g.galeriaId}/excluir`, { metodo: "POST", cookie: c, campos: { confirmar_nome: nome } });
  assert.equal((await post(app.cookieA, "Outra Pessoa")).status, 400);
  assert.equal((await post(app.cookieB, g.nome)).status, 404);
  assert.deepEqual((await cota(app, app.estudioA)).usado, 2 * POR_FOTO);
  assert.equal((await post(app.cookieA, g.nome)).status, 303);
  assert.deepEqual(await cota(app, app.estudioA), { usado: 0, reservado: 0 }, "tudo devolvido, inclusive a reserva em andamento");
  for (const id of ids) assert.equal(await app.armazenamento.ler(id), null);
  const [gal] = await app.priv<{ estado: string }>("select estado from galeria where id = $1", [g.galeriaId]);
  assert.equal(gal.estado, "encerrada");
  assert.equal((await app.priv("select 1 from galeria_link where galeria_id = $1 and revogado_em is null", [g.galeriaId])).length, 0);
  assert.equal((await api(app, "galeria", { cookie })).status, 401);
  assert.equal((await post(app.cookieA, g.nome)).status, 409, "ja encerrada");
  assert.match(await (await app.pedir("/auditoria", { cookie: app.cookieA })).text(), /Galeria excluída/);
});

test("links vencem junto: link de download de alta ja emitido nao abre depois que a alta e apagada; entrega prorrogada nao reabre arquivo apagado", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 1 });
  const l = await gerarLink(app, g.galeriaId);
  const cookie = await abrirSessao(app, l);
  await app.pedirCru(`/galerias/${g.galeriaId}/entrega/marcar`, { metodo: "POST", cookie: app.cookieA, tipo: "application/x-www-form-urlencoded", corpo: `acao=salvar&foto=${g.fotos[0]}` });
  await app.pedir(`/galerias/${g.galeriaId}/entrega/liberar`, { metodo: "POST", cookie: app.cookieA, campos: { pagamento_conferido: "1", dias: "5" } });
  const d = await api(app, "entrega", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0] } });
  assert.equal((await app.pedir(d.json.download.link, { cookie })).status, 200);
  const entrega = (await app.priv<{ e: string }>("select entrega_expira_em as e from galeria where id = $1", [g.galeriaId]))[0].e;
  await executarExpiracoes(app.banco, app.armazenamento, mais(new Date(entrega), 3_600_000), { modo: "real" });
  assert.equal((await app.pedir(d.json.download.link, { cookie })).status, 404);
  await app.priv("update galeria set entrega_expira_em = now() - interval '1 hour' where id = $1", [g.galeriaId]);
  const pr = await app.pedir(`/galerias/${g.galeriaId}/entrega/prorrogar`, { metodo: "POST", cookie: app.cookieA, campos: { dias: "7" } });
  assert.equal(pr.status, 409);
});

test("configuracao: o padrao do servidor e SIMULACAO; so o texto exato 'real' apaga; valores invalidos falham em vez de virar 'real'; o temporizador em simulacao so relata", async () => {
  assert.deepEqual(lerConfigExpiracao({}), CONFIG_EXPIRACAO_PADRAO);
  assert.equal(CONFIG_EXPIRACAO_PADRAO.modo, "simulacao");
  assert.equal(lerConfigExpiracao({ EXPIRACAO_MODO: "" }).modo, "simulacao");
  assert.equal(lerConfigExpiracao({ EXPIRACAO_MODO: "real", EXPIRACAO_LOTE: "10", EXPIRACAO_INTERVALO_MIN: "5" }).modo, "real");
  for (const ruim of ["REAL", "Real", "sim", "true", "1", "apagar", " real"]) assert.throws(() => lerConfigExpiracao({ EXPIRACAO_MODO: ruim }), /EXPIRACAO_MODO invalido/, ruim);
  assert.throws(() => lerConfigExpiracao({ EXPIRACAO_LOTE: "0" }), /EXPIRACAO_LOTE/);
  assert.throws(() => lerConfigExpiracao({ EXPIRACAO_INTERVALO_MIN: "abc" }), /EXPIRACAO_INTERVALO_MIN/);
  const { app, a1 } = await cenarioDois();
  await prazos(app, a1.galeriaId, mais(T0, 1 * DIA), mais(T0, 3 * DIA));
  const antes = JSON.stringify(await estados(app));
  const linhas: string[] = [];
  const parar = iniciarTemporizadorExpiracao(app.banco, app.armazenamento, CONFIG_EXPIRACAO_PADRAO, { agora: () => mais(T0, 10 * DIA), log: (t) => linhas.push(t), primeiraEmMs: 5 });
  for (let i = 0; i < 200 && linhas.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  parar();
  assert.equal(linhas.length, 2, "uma linha da expiracao e uma da varredura de orfaos (TSK-0072)");
  assert.match(linhas[1], /\[orfaos\] modo=simulacao \(nada foi apagado\)/);
  assert.match(linhas[0], /modo=simulacao: APAGARIA \(simulacao, nada foi apagado\) 3 alta\(s\) e 6 previa/);
  assert.equal(JSON.stringify(await estados(app)), antes, "o temporizador em simulacao nao apagou nada");
});
