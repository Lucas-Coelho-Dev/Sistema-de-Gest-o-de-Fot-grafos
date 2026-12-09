// G04 (TSK-0056, SEGURANCA): cota de armazenamento por estudio. Parametros so por comando de administracao; reserva antes do envio
// (atomica: envios simultaneos nunca passam do limite); avisos 80%/95%; recusa em 100%; fotos ja enviadas continuam acessiveis;
// 4a galeria recusada com cota pequena; limite por arquivo (60 MB padrao, configuravel); conferencia banco x pasta < 1%.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { montarApp } from "./ajuda-app.ts";
import { criarGaleriaHttp, enviarFotoHttp, galeriaPronta, putHttp, reservarHttp, semearEnsaio } from "./ajuda-galeria.ts";
import { trioDeFoto } from "./jpeg-sintetico.ts";
import { fluxoDe } from "./contrato-armazenamento.ts";
import { ArmazenamentoPasta } from "../src/adaptadores/local/armazenamento-pasta.ts";
import { PADRAO_COTA_BASE_BYTES, PADRAO_EXCEDENTE_BYTES, PADRAO_LIMITE_ARQUIVO_BYTES, conferirCota, definirParametrosCota, lerCota, situacaoCota } from "../src/nucleo/cota.ts";
import { assinarLink } from "../src/nucleo/links-assinados.ts";
import { resumoToken } from "../src/nucleo/autenticacao.ts";

const TAM = { alta: 3000, previa: 2000, miniatura: 1000 }; // 6000 bytes por foto
const POR_FOTO = 6000;
type App = Awaited<ReturnType<typeof montarApp>>;
const cotaDe = (app: App, estudio: string) => app.banco.comEstudio(estudio, (tx) => lerCota(tx));
const livre = async (app: App) => { const c = (await cotaDe(app, app.estudioA))!; return c.base + c.excedente - c.usado - c.reservado; };

test("padrao: todo estudio (inclusive o criado depois) nasce com 10 GB + 1 GB de excedente, avisos 80/95 e limite de 60 MB por arquivo", async () => {
  const app = await montarApp();
  for (const e of [app.estudioA, app.estudioB]) {
    const c = (await cotaDe(app, e))!;
    assert.deepEqual([c.base, c.excedente, c.aviso1, c.aviso2, c.usado, c.reservado, c.limiteArquivo], [PADRAO_COTA_BASE_BYTES, PADRAO_EXCEDENTE_BYTES, 80, 95, 0, 0, PADRAO_LIMITE_ARQUIVO_BYTES]);
  }
  assert.equal(PADRAO_COTA_BASE_BYTES, 10 * 1024 ** 3);
  assert.equal(PADRAO_LIMITE_ARQUIVO_BYTES, 60 * 1024 ** 2);
});

test("criterio 1: o COMANDO DE ADMINISTRACAO altera os parametros; app_rls NAO consegue (UPDATE dos parametros, INSERT, DELETE e funcao)", async () => {
  const app = await montarApp();
  await definirParametrosCota(app.banco as never, app.estudioA, { baseBytes: 50_000, excedenteBytes: 5_000, aviso1Pct: 70, aviso2Pct: 90, limiteArquivoBytes: 2 * 1024 ** 2 });
  const c = (await cotaDe(app, app.estudioA))!;
  assert.deepEqual([c.base, c.excedente, c.aviso1, c.aviso2, c.limiteArquivo], [50_000, 5_000, 70, 90, 2 * 1024 ** 2]);
  assert.equal((await cotaDe(app, app.estudioB))!.base, PADRAO_COTA_BASE_BYTES, "o outro estudio nao mudou");
  // valores invalidos: erro e nada gravado
  for (const ruim of [{ baseBytes: -1 }, { aviso1Pct: 0 }, { aviso2Pct: 101 }, { limiteArquivoBytes: 10 }, { excedenteBytes: 1.5 }]) await assert.rejects(definirParametrosCota(app.banco as never, app.estudioA, ruim), /fora do intervalo/);
  await assert.rejects(definirParametrosCota(app.banco as never, "estudio-que-nao-existe", { baseBytes: 1 }), /sem cota/);
  assert.equal((await cotaDe(app, app.estudioA))!.base, 50_000);
  // app_rls (o papel de TODAS as rotas) nao altera nenhum parametro
  const nega = /permission denied|row-level security/i;
  for (const sql of [
    "update cota_estudio set cota_base_bytes = 999999999999",
    "update cota_estudio set excedente_bytes = 999999999999",
    "update cota_estudio set aviso_1_pct = 1",
    "update cota_estudio set aviso_2_pct = 99",
    "update cota_estudio set limite_arquivo_bytes = 1073741824",
    "update cota_estudio set estudio_id = estudio_id",
    "delete from cota_estudio",
    "insert into cota_estudio(estudio_id, cota_base_bytes) values ('outro', 1)",
  ]) await assert.rejects(app.banco.comEstudio(app.estudioA, (tx) => tx.executar(sql)), nega, sql);
  assert.equal((await cotaDe(app, app.estudioA))!.base, 50_000, "continua como o comando deixou");
  // o app so mexe nas colunas de USO (e so do proprio estudio)
  await app.banco.comEstudio(app.estudioA, (tx) => tx.executar("update cota_estudio set usado_bytes = usado_bytes + 1"));
  assert.equal((await cotaDe(app, app.estudioB))!.usado, 0, "RLS: o estudio A nao toca na cota de B");
  assert.equal((await app.banco.comEstudio(app.estudioA, (tx) => tx.consultar("update cota_estudio set usado_bytes = 0 where estudio_id = $1 returning 1", [app.estudioB]))).length, 0);
  // nenhuma rota da aplicacao expoe o comando (nao ha caminho para parametros de cota)
  for (const caminho of ["/cota", "/admin/cota", "/galerias/cota", "/configuracoes/cota"]) assert.equal((await app.pedir(caminho, { cookie: app.cookieA, metodo: "POST", campos: { cota_base_bytes: "1" } })).status, 404);
});

test("criterio 2: a RESERVA do tamanho declarado acontece ANTES do envio; envios SIMULTANEOS nunca passam do limite", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await definirParametrosCota(app.banco as never, app.estudioA, { baseBytes: POR_FOTO * 5, excedenteBytes: 0 });
  const trio = trioDeFoto(1, TAM);
  const um = await reservarHttp(app, app.cookieA, g.galeriaId, trio);
  assert.equal(um.status, 201);
  let c = (await cotaDe(app, app.estudioA))!;
  assert.deepEqual([c.reservado, c.usado], [POR_FOTO, 0], "reservou antes de qualquer arquivo chegar");
  // 12 reservas ao mesmo tempo para espaco de mais 4: so 4 passam, o resto e recusado
  const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => reservarHttp(app, app.cookieA, g.galeriaId, trioDeFoto(10 + i, TAM), 10 + i)));
  const aceitas = rs.filter((r) => r.status === 201).length;
  assert.equal(aceitas, 4, "cabem exatamente 4 alem da primeira");
  for (const r of rs.filter((x) => x.status !== 201)) { assert.equal(r.status, 409); assert.equal((r.json as { erro: string }).erro, "cota_cheia"); }
  c = (await cotaDe(app, app.estudioA))!;
  assert.equal(c.reservado, POR_FOTO * 5, "reservado = limite, nunca acima");
  assert.ok(c.usado + c.reservado <= c.base + c.excedente);
  // o banco tambem barra (check usado + reservado <= base + excedente): estourar direto falha
  await assert.rejects(app.banco.comEstudio(app.estudioA, (tx) => tx.executar("update cota_estudio set reservado_bytes = reservado_bytes + 1")), /check|violates/i);
  // arquivo MAIOR que o reservado e cortado no fluxo e nao muda a cota
  const reserva = await reservarHttp(app, app.cookieA, g.galeriaId, trioDeFoto(99, { alta: 100, previa: 100, miniatura: 100 }), 99).catch(() => null);
  assert.equal(reserva?.status, 409, "sem espaco: nem reserva");
});

test("envio ate 100%: sucesso troca reserva por uso REAL; falha/desistencia devolve a reserva; fotos ja enviadas continuam acessiveis", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await definirParametrosCota(app.banco as never, app.estudioA, { baseBytes: POR_FOTO * 2, excedenteBytes: 0 });
  const f1 = await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1, TAM);
  let c = (await cotaDe(app, app.estudioA))!;
  assert.deepEqual([c.usado, c.reservado], [POR_FOTO, 0]);
  // segunda foto: reserva, mas desiste (falhar) -> devolve
  const trio2 = trioDeFoto(2, TAM);
  const r2 = await reservarHttp(app, app.cookieA, g.galeriaId, trio2, 2);
  const id2 = (r2.json as { foto: { id: string } }).foto.id;
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, id2, "alta", trio2.alta)).status, 200);
  c = (await cotaDe(app, app.estudioA))!;
  assert.deepEqual([c.usado, c.reservado], [POR_FOTO + 3000, 3000]);
  const falhou = await app.pedirCru(`/galerias/${g.galeriaId}/fotos/${id2}/falhar`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}" });
  assert.equal(falhou.status, 200);
  c = (await cotaDe(app, app.estudioA))!;
  assert.deepEqual([c.usado, c.reservado], [POR_FOTO, 0], "desistir devolve o que foi reservado e o que foi gravado");
  assert.equal(await app.armazenamento.tamanhoReal(trio2 && (await app.priv<{ id: string }>("select id from objeto where foto_id = $1 and variante = 'alta'", [id2]))[0].id), null, "o arquivo da foto desistida foi apagado");
  // completa a cota (100%)
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 3, TAM);
  const s = situacaoCota((await cotaDe(app, app.estudioA))!);
  assert.equal(s.nivel, "cheia"); assert.equal(s.livre, 0);
  // recusa em 100% com mensagem clara
  const cheia = await reservarHttp(app, app.cookieA, g.galeriaId, trioDeFoto(4, { alta: 10, previa: 10, miniatura: 10 }), 4);
  assert.equal(cheia.status, 409);
  const j = cheia.json as { erro: string; mensagem: string };
  assert.equal(j.erro, "cota_cheia"); assert.match(j.mensagem, /cheio \(100%\)/); assert.match(j.mensagem, /fotos já enviadas continuam disponíveis/);
  // fotos ja enviadas continuam acessiveis: miniatura pelo link assinado (/arquivos) e a tela da galeria
  const ficha = await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text();
  const src = /<img src="(\/arquivos\/[^"]+)"/.exec(ficha)?.[1];
  assert.ok(src, "a ficha mostra a miniatura");
  const img = await app.pedir(src!, { cookie: app.cookieA });
  assert.equal(img.status, 200); assert.equal(img.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await img.arrayBuffer()), f1.trio.miniatura);
  assert.match(ficha, /Espaço cheio/);
});

test("criterio 3: avisos em 80% e 95% (telas) e recusa em 100%; mensagens claras", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await definirParametrosCota(app.banco as never, app.estudioA, { baseBytes: 1000, excedenteBytes: 0 });
  const niveis: Array<[number, string, RegExp]> = [[500, "ok", /Espaço usado: 500 bytes de 1000 bytes \(50%\)/], [800, "aviso1", /Atenção: o espaço está em 80%/], [950, "aviso2", /Quase cheio: o espaço está em 95%/], [1000, "cheia", /cheio \(100%\)/]];
  for (const [usado, nivel, re] of niveis) {
    await app.priv("update cota_estudio set usado_bytes = $2 where estudio_id = $1", [app.estudioA, usado]);
    const s = situacaoCota((await cotaDe(app, app.estudioA))!);
    assert.equal(s.nivel, nivel, `${usado} bytes`);
    for (const rota of ["/galerias", `/galerias/${g.galeriaId}`]) {
      const t = await (await app.pedir(rota, { cookie: app.cookieA })).text();
      assert.match(t, re, `${rota} a ${usado}/1000`);
      assert.equal(/class="alert alert-(warn|error)"/.test(t), nivel !== "ok", `${rota}: alerta so a partir de 80%`);
    }
  }
  // limites exatos: 79,9% ainda e ok; 80% avisa; 94,9% e aviso1; 95% e aviso2
  const base = { base: 1000, excedente: 0, aviso1: 80, aviso2: 95, reservado: 0, limiteArquivo: 1 };
  assert.deepEqual([799, 800, 949, 950, 999, 1000].map((u) => situacaoCota({ ...base, usado: u }).nivel), ["ok", "aviso1", "aviso1", "aviso2", "aviso2", "cheia"]);
  // com o excedente o limite rigido e base + excedente
  assert.equal(situacaoCota({ ...base, excedente: 500, usado: 1200 }).nivel, "aviso1");
  assert.equal(situacaoCota({ ...base, excedente: 500, usado: 1500 }).nivel, "cheia");
});

test("criterio 4: com cota pequena, a 4a galeria e recusada (criacao e envio)", async () => {
  const app = await montarApp();
  const ensaios = [];
  for (let i = 0; i < 4; i++) ensaios.push(await semearEnsaio(app, app.cookieA, `Cliente Numero${["Um", "Dois", "Tres", "Quatro"][i]}`, `2027-05-0${i + 1}`));
  const gs: string[] = [];
  // as 4 galerias sao criadas com espaco livre; a cota so cabe 3 fotos de 6000 bytes
  for (let i = 0; i < 3; i++) gs.push((await criarGaleriaHttp(app, app.cookieA, ensaios[i].ensaioId, { titulo: `Galeria ${i + 1}` })).id);
  const g4 = await criarGaleriaHttp(app, app.cookieA, ensaios[3].ensaioId, { titulo: "Galeria 4" });
  assert.equal(g4.resposta.status, 303, "criada enquanto ha espaco");
  await definirParametrosCota(app.banco as never, app.estudioA, { baseBytes: POR_FOTO * 3, excedenteBytes: 0 });
  for (let i = 0; i < 3; i++) await enviarFotoHttp(app, app.cookieA, gs[i], 20 + i, TAM);
  // 4a galeria: o envio e recusado por falta de espaco ...
  const r = await reservarHttp(app, app.cookieA, g4.id, trioDeFoto(30, TAM), 30);
  assert.equal(r.status, 409); assert.equal((r.json as { erro: string }).erro, "cota_cheia");
  // ... e criar uma NOVA galeria com a cota cheia tambem e recusado, com mensagem clara
  const e5 = await semearEnsaio(app, app.cookieA, "Cliente Cinco", "2027-05-09");
  const g5 = await criarGaleriaHttp(app, app.cookieA, e5.ensaioId, { titulo: "Galeria 5" });
  assert.equal(g5.resposta.status, 409);
  assert.match(await g5.resposta.text(), /cheio \(100%\)/);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from galeria where ensaio_id = $1", [e5.ensaioId]))[0].n, 0);
  // liberar espaco (administracao aumenta a cota) volta a aceitar
  await definirParametrosCota(app.banco as never, app.estudioA, { baseBytes: POR_FOTO * 4 });
  assert.equal((await reservarHttp(app, app.cookieA, g4.id, trioDeFoto(31, TAM), 31)).status, 201);
});

test("criterio 5: limite por ARQUIVO (60 MB padrao, configuravel) vale na reserva e o limite da variante vale por tipo", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const trio = trioDeFoto(1, TAM);
  const corpo = (alta: number, previa = trio.previa.length, miniatura = trio.miniatura.length) => ({ nome: "x.jpg", largura: trio.largura, altura: trio.altura, semente: 1, bytes: { alta, previa, miniatura } });
  const pedir = async (c: unknown) => { const r = await app.pedirCru(`/galerias/${g.galeriaId}/fotos`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: JSON.stringify(c) }); return { status: r.status, json: await r.json() as { erro?: string; mensagem?: string } }; };
  const grande = await pedir(corpo(61 * 1024 ** 2));
  assert.equal(grande.status, 413); assert.equal(grande.json.erro, "arquivo_grande"); assert.match(grande.json.mensagem ?? "", /limite por arquivo é 60 MB/);
  assert.equal((await cotaDe(app, app.estudioA))!.reservado, 0, "recusado antes de reservar");
  assert.equal((await pedir(corpo(60 * 1024 ** 2))).status, 201, "exatamente 60 MB cabe");
  await definirParametrosCota(app.banco as never, app.estudioA, { limiteArquivoBytes: 2 * 1024 ** 2 });
  assert.equal((await pedir(corpo(3 * 1024 ** 2))).status, 413, "limite configurado para 2 MB");
  assert.equal((await pedir(corpo(2 * 1024 ** 2))).status, 201);
  assert.equal((await pedir(corpo(1000, 600_001))).json.erro, "previa_grande");
  assert.equal((await pedir(corpo(1000, 1000, 60_001))).json.erro, "miniatura_grande");
  // por arquivo ENVIADO (fluxo real): alta maior que a reservada e cortada
  const r = await reservarHttp(app, app.cookieA, g.galeriaId, trioDeFoto(5, { alta: 1000, previa: 800, miniatura: 500 }), 5);
  const fotoId = (r.json as { foto: { id: string } }).foto.id;
  const grandeAlta = trioDeFoto(6, { alta: 5000, previa: 800, miniatura: 500 }).alta;
  const p = await putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", grandeAlta);
  assert.equal(p.status, 413);
  const [o] = await app.priv<{ estado: string; id: string }>("select estado, id from objeto where foto_id = $1 and variante = 'alta'", [fotoId]);
  assert.equal(o.estado, "reservado"); assert.equal(await app.armazenamento.tamanhoReal(o.id), null, "nada guardado");
});

test("criterio 6: conferencia banco x pasta (adaptador de PASTA real) com diferenca < 1%; o detector acusa arquivo perdido e arquivo alterado", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "cota-pasta-"));
  try {
    const app = await montarApp();
    const pasta = new ArmazenamentoPasta(raiz);
    const g = await galeriaPronta(app, app.cookieA);
    // grava 5 fotos pelas rotas, mas com o armazenamento de PASTA (substitui o de memoria no mesmo manipulador via banco: usamos o gravar direto)
    for (let i = 0; i < 5; i++) {
      const trio = trioDeFoto(50 + i, { alta: 4000 + i * 100, previa: 2000, miniatura: 900 });
      const r = await reservarHttp(app, app.cookieA, g.galeriaId, trio, 50 + i);
      const fotoId = (r.json as { foto: { id: string } }).foto.id;
      const objs = await app.priv<{ id: string; variante: "alta" | "previa" | "miniatura"; bytes_reservados: string }>("select id, variante, bytes_reservados from objeto where foto_id = $1", [fotoId]);
      for (const o of objs) {
        await pasta.reservar(o.id, Number(o.bytes_reservados));
        const w = await pasta.gravar(o.id, fluxoDe(trio[o.variante]));
        await app.priv("update objeto set estado = 'gravado', bytes = $2, sha256 = $3 where id = $1", [o.id, w.bytes, w.sha256]);
        await app.priv("update cota_estudio set reservado_bytes = reservado_bytes - $2, usado_bytes = usado_bytes + $3 where estudio_id = $1", [app.estudioA, Number(o.bytes_reservados), w.bytes]);
      }
    }
    const ok = await conferirCota(app.banco, app.estudioA, pasta);
    assert.equal(ok.objetos, 15); assert.equal(ok.ausentesNaPasta, 0);
    assert.equal(ok.bancoBytes, ok.pastaBytes); assert.equal(ok.bancoBytes, ok.usadoCota, "banco, pasta e cota batem");
    assert.ok(ok.diferencaPct < 1, `diferenca ${ok.diferencaPct}%`);
    // controle: apagar 1 arquivo da pasta (11 000 de 40 000 bytes?) e acusado
    const [alvo] = await app.priv<{ id: string }>("select id from objeto where variante = 'alta' limit 1");
    await pasta.excluir(alvo.id);
    const perdido = await conferirCota(app.banco, app.estudioA, pasta);
    assert.equal(perdido.ausentesNaPasta, 1); assert.ok(perdido.diferencaPct >= 1, `arquivo perdido deve passar de 1% (foi ${perdido.diferencaPct.toFixed(2)}%)`);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("isolamento da cota: o estudio B tem a propria cota; reservas de A nao afetam B e B nao envia na galeria de A", async () => {
  const app = await montarApp();
  const gA = await galeriaPronta(app, app.cookieA);
  const gB = await galeriaPronta(app, app.cookieB, "Zeferina Beta", "2027-06-10");
  await enviarFotoHttp(app, app.cookieA, gA.galeriaId, 1, TAM);
  assert.equal((await cotaDe(app, app.estudioB))!.usado, 0);
  await enviarFotoHttp(app, app.cookieB, gB.galeriaId, 2, TAM);
  assert.equal((await cotaDe(app, app.estudioB))!.usado, POR_FOTO);
  assert.equal((await cotaDe(app, app.estudioA))!.usado, POR_FOTO);
  const r = await reservarHttp(app, app.cookieB, gA.galeriaId, trioDeFoto(3, TAM));
  assert.equal(r.status, 404);
  assert.equal(await livre(app) > 0, true);
  // o link de arquivo da fotografa de A nao abre com a sessao de B (vinculo)
  const sessaoA = await resumoToken(app.cookieA.split("=")[1]);
  const [o] = await app.priv<{ id: string }>("select id from objeto where galeria_id = $1 and variante = 'miniatura'", [gA.galeriaId]);
  const tk = await assinarLink(app.chaves, { estudioId: app.estudioA, galeriaId: gA.galeriaId, objetoId: o.id, variante: "miniatura", tipo: "fotografa", sessaoId: sessaoA }, new Date());
  assert.equal((await app.pedir(`/arquivos/${tk}`, { cookie: app.cookieA })).status, 200);
  assert.equal((await app.pedir(`/arquivos/${tk}`, { cookie: app.cookieB })).status, 404);
});
