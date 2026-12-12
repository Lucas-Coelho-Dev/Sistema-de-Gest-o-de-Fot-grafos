// G05 (TSK-0057, SEGURANCA): envio de fotos em lote, validacao no SERVIDOR (JPEG por marcadores, EXIF, EOI, teto por variante, bytes pelo
// fluxo real, temporario + criacao exclusiva), progresso/reenvio e as funcoes puras da marca d'agua. Imagens sinteticas.
// O navegador de verdade (Worker, canvas, EXIF removido, lote 40 x ~25 MB) e provado em e2e/galeria-envio.spec.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { montarApp } from "./ajuda-app.ts";
import { enviarFotoHttp, galeriaPronta, putHttp, reservarHttp, type App } from "./ajuda-galeria.ts";
import { jpegSintetico, trioDeFoto } from "./jpeg-sintetico.ts";
import { JS_ENVIO, JS_ENVIO_PROC, JS_ENVIO_WORKER, JS_VER } from "../src/web/envio-js.ts";
import { MINIATURA_MAX_BYTES, PREVIA_MAX_BYTES } from "../src/nucleo/fotos.ts";

const bytesDe = (s: string) => new TextEncoder().encode(s);
const hex = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
const fluxoEmPedacos = (b: Uint8Array, pedaco: number) => { let i = 0; return new ReadableStream<Uint8Array>({ pull(c) { if (i >= b.length) c.close(); else { c.enqueue(b.slice(i, i + pedaco)); i += pedaco; } } }); };

async function comReserva(app: App, galeriaId: string, tam = { alta: 3000, previa: 2000, miniatura: 900 }, semente = 1) {
  const trio = trioDeFoto(semente, tam);
  const r = await reservarHttp(app, app.cookieA, galeriaId, trio, semente);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { trio, fotoId: (r.json as { foto: { id: string } }).foto.id, objetos: (r.json as { objetos: Record<string, { id: string }> }).objetos };
}
const cota = async (app: App) => {
  const [c] = await app.priv<{ usado_bytes: number | string; reservado_bytes: number | string }>("select usado_bytes, reservado_bytes from cota_estudio where estudio_id = $1", [app.estudioA]);
  return { usado_bytes: String(c.usado_bytes), reservado_bytes: String(c.reservado_bytes) };
};

test("fluxo completo: reserva -> 3 arquivos (alta, previa, miniatura) -> concluir; bytes e sha256 gravados pelo FLUXO; cota troca reserva por uso real", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const { trio, fotoId, objetos } = await comReserva(app, g.galeriaId);
  assert.deepEqual(await cota(app), { usado_bytes: "0", reservado_bytes: String(3000 + 2000 + 900) });
  for (const v of ["alta", "previa", "miniatura"] as const) {
    const p = await putHttp(app, app.cookieA, g.galeriaId, fotoId, v, fluxoEmPedacos(trio[v], 333));
    assert.equal(p.status, 200, `${v}: ${JSON.stringify(p.json)}`);
    assert.equal((p.json as { bytes: number }).bytes, trio[v].length);
  }
  const antes = await app.priv<{ estado: string }>("select estado from foto where id = $1", [fotoId]);
  assert.equal(antes[0].estado, "enviando", "so vira pronta ao concluir");
  const c = await app.pedirCru(`/galerias/${g.galeriaId}/fotos/${fotoId}/concluir`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}" });
  assert.deepEqual(await c.json(), { ok: true, prontas: 1 });
  const obj = await app.priv<{ id: string; variante: string; estado: string; bytes: string; sha256: string }>("select id, variante, estado, bytes, sha256 from objeto where foto_id = $1 order by variante", [fotoId]);
  assert.equal(obj.length, 3);
  for (const o of obj) {
    assert.equal(o.estado, "gravado");
    const v = o.variante as "alta" | "previa" | "miniatura";
    assert.equal(Number(o.bytes), trio[v].length); assert.equal(o.sha256, await hex(trio[v]));
    assert.equal(o.id, objetos[v].id);
    assert.equal(await app.armazenamento.tamanhoReal(o.id), trio[v].length, "o arquivo esta no armazenamento sob a chave do objeto (UUID)");
  }
  assert.deepEqual(await cota(app), { usado_bytes: "5900", reservado_bytes: "0" });
  const f = (await app.priv<{ estado: string; semente_marca: number; largura: number; altura: number; nome_exibicao: string; ordem: number }>("select * from foto where id = $1", [fotoId]))[0];
  assert.deepEqual([f.estado, f.semente_marca, f.largura, f.altura, f.nome_exibicao, f.ordem], ["pronta", 1, 1536, 1024, "DSC_0001.jpg", 1], "semente da marca registrada por foto");
});

test("criterio 2: semente da marca registrada POR FOTO (10 fotos = 10 sementes diferentes, as enviadas)", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const sementes = [101, 2_000_000_000, 7, 123456789, 42, 99999, 1, 0, 2147483647, 31337];
  for (const s of sementes) await enviarFotoHttp(app, app.cookieA, g.galeriaId, s);
  const gravadas = (await app.priv<{ s: number }>("select semente_marca as s from foto where galeria_id = $1 order by ordem", [g.galeriaId])).map((x) => x.s);
  assert.deepEqual(gravadas, sementes);
  // semente fora da faixa ou nao inteira e recusada
  const trio = trioDeFoto(1);
  for (const ruim of [-1, 2 ** 31, 1.5, "7", null]) assert.equal((await reservarHttp(app, app.cookieA, g.galeriaId, trio, 1, { semente: ruim })).status, 400, String(ruim));
});

/** Carrega o script do navegador num contexto isolado e devolve o objeto PrimeiraLuzEnvio (funcoes puras testaveis em Node). */
function carregarProc() {
  const contexto: Record<string, unknown> = { Math, performance, console };
  const alvo = vm.createContext(contexto);
  (contexto as { self: unknown }).self = alvo;
  vm.runInContext(JS_ENVIO_PROC, alvo);
  return contexto.PrimeiraLuzEnvio as {
    parametrosMarca(semente: number, w: number, h: number, tw: number, intensidade: number): { angulo: number; fs: number; dx: number; dy: number; opacidade: number };
    marcaCobreCentro(p: { dx: number; dy: number; fs: number }, tw: number): boolean;
    LADO_PREVIA: number; LADO_MINIATURA: number; MAX_PREVIA: number; MAX_MINIATURA: number;
  };
}

test("criterio 2: a marca COBRE o centro da foto em qualquer semente, e em 10 previas a posicao difere em >= 8 (angulo/deslocamento); reproduzivel pela semente", () => {
  const P = carregarProc();
  const tw = 420; // largura tipica do texto
  for (let semente = 0; semente < 3000; semente += 7) {
    const p = P.parametrosMarca(semente, 2048, 1365, tw, 40);
    assert.ok(P.marcaCobreCentro(p, tw), `semente ${semente}: a copia central do texto nao cobre o centro (dx ${p.dx}, dy ${p.dy})`);
    assert.ok(Math.abs(p.dx) <= tw / 4 + 1e-9 && Math.abs(p.dy) <= p.fs * 0.3 + 1e-9);
  }
  // controle negativo: um deslocamento fora da caixa NAO cobre o centro
  assert.equal(P.marcaCobreCentro({ dx: tw, dy: 0, fs: 30 }, tw), false);
  assert.equal(P.marcaCobreCentro({ dx: 0, dy: 40, fs: 30 }, tw), false);
  // 10 previas com sementes aleatorias: posicoes distintas (arredondadas a 1 px e 0,5 grau) em pelo menos 8
  for (let rodada = 0; rodada < 50; rodada++) {
    const sementes = Array.from({ length: 10 }, () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] & 0x7fffffff; });
    const posicoes = new Set(sementes.map((s) => { const p = P.parametrosMarca(s, 2048, 1365, tw, 40); return `${Math.round(p.dx)}|${Math.round(p.dy)}|${Math.round((p.angulo * 180) / Math.PI * 2)}`; }));
    assert.ok(posicoes.size >= 8, `rodada ${rodada}: so ${posicoes.size} posicoes distintas em 10 previas`);
  }
  // mesma semente = mesma posicao (rastreavel); intensidade muda so a opacidade
  assert.deepEqual(P.parametrosMarca(777, 2048, 1365, tw, 40), P.parametrosMarca(777, 2048, 1365, tw, 40));
  const fraca = P.parametrosMarca(777, 2048, 1365, tw, 10), forte = P.parametrosMarca(777, 2048, 1365, tw, 90);
  assert.ok(forte.opacidade > fraca.opacidade && fraca.dx === forte.dx && fraca.angulo === forte.angulo);
  // metas do navegador: 2048 px, <= 0,6 MB (580 KB de alvo), miniatura 400 px <= 60 KB (55 KB de alvo)
  assert.deepEqual([P.LADO_PREVIA, P.LADO_MINIATURA, P.MAX_PREVIA <= PREVIA_MAX_BYTES, P.MAX_MINIATURA <= MINIATURA_MAX_BYTES], [2048, 400, true, true]);
  assert.ok(PREVIA_MAX_BYTES <= 0.6 * 1_000_000 && MINIATURA_MAX_BYTES <= 60 * 1000);
});

test("scripts do navegador: arquivos estaticos declarados, sintaxe valida, Worker proprio, arrastar e soltar E botao, progresso por arquivo, sem APIs perigosas", () => {
  for (const [nome, js] of Object.entries({ JS_ENVIO, JS_ENVIO_PROC, JS_ENVIO_WORKER, JS_VER })) {
    assert.doesNotThrow(() => new vm.Script(js, { filename: nome }), `${nome}: sintaxe`);
    assert.ok(!/\beval\(|new Function|innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js), `${nome}: API perigosa`);
  }
  assert.match(JS_ENVIO_WORKER, /importScripts\("\/assets\/envio-proc\.js"\)/);
  assert.match(JS_ENVIO, /envio-arquivos/);
  assert.match(JS_ENVIO, /"drop"/); assert.match(JS_ENVIO, /envio-escolher/);
  assert.match(JS_ENVIO, /upload\.onprogress/); assert.match(JS_ENVIO, /createElement\("progress"\)/);
  assert.match(JS_ENVIO, /envio-repetir/);
});

test("servidor entrega os scripts como arquivos estaticos (text/javascript, nosniff) e a ficha da galeria os referencia sem script inline", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  for (const [rota, js] of [["/assets/envio.js", JS_ENVIO], ["/assets/envio-proc.js", JS_ENVIO_PROC], ["/assets/envio-worker.js", JS_ENVIO_WORKER], ["/assets/ver.js", JS_VER]] as const) {
    const r = await app.pedir(rota);
    assert.equal(r.status, 200, rota); assert.match(r.headers.get("content-type") ?? "", /^text\/javascript/); assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(await r.text(), js);
    assert.equal((await app.pedir(rota, { metodo: "POST", campos: {} })).status, 405);
  }
  const resp = await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA });
  const ficha = await resp.text();
  assert.match(ficha, /<script src="\/assets\/envio\.js" defer><\/script>/);
  assert.ok(!/<script(?![^>]*\ssrc=)/.test(ficha), "nenhum script inline");
  assert.match(ficha, /id="envio-escolher"/); assert.match(ficha, /id="envio-soltar"/);
  assert.match(ficha, /data-marca="Mariana Souza · #ABC123"/);
  const csp = resp.headers.get("content-security-policy") ?? "";
  assert.ok(/script-src 'self'/.test(csp) && !/unsafe-inline|unsafe-eval/.test(csp));
});

test("criterio 4: servidor RECUSA arquivo sem assinatura JPEG (HTML, PNG, texto, SVG) em TODAS as variantes; nada fica gravado e a reserva continua", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const { fotoId, objetos } = await comReserva(app, g.galeriaId);
  const falsos: Record<string, Uint8Array> = {
    html: bytesDe("<html><script>alert(1)</script></html>" + " ".repeat(100)), png: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(200).fill(7)]), texto: bytesDe("x".repeat(300)),
    svg: bytesDe('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  };
  for (const v of ["alta", "previa", "miniatura"] as const) {
    for (const [nome, b] of Object.entries(falsos)) {
      const p = await putHttp(app, app.cookieA, g.galeriaId, fotoId, v, b);
      assert.equal(p.status, 422, `${v}/${nome}: ${p.status}`);
      assert.equal((p.json as { erro: string }).erro, "jpeg_assinatura", `${v}/${nome}`);
    }
    assert.equal(await app.armazenamento.tamanhoReal(objetos[v].id), null, `${v}: nada gravado`);
  }
  const estados = await app.priv<{ estado: string }>("select estado from objeto where foto_id = $1", [fotoId]);
  assert.ok(estados.every((e) => e.estado === "reservado"));
  assert.deepEqual(await cota(app), { usado_bytes: "0", reservado_bytes: "5900" });
  // tipo de conteudo errado no cabecalho tambem e recusado antes de ler o corpo
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, fotoId, "previa", jpegSintetico({ largura: 1536, altura: 1024, bytes: 2000 }), { tipo: "text/html" })).status, 415);
});

test("criterio 3 e 4: previa/miniatura com APP1/Exif/GPS (cabecalho, comentario), sem EOI, bytes depois do EOI ou dimensoes acima do limite sao RECUSADAS", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const casos: Array<[string, Uint8Array, RegExp]> = [
    ["APP1/Exif", jpegSintetico({ largura: 1536, altura: 1024, bytes: 2000, app1: true }), /jpeg_app1_exif/],
    ["Exif no comentario (COM e sempre recusado)", jpegSintetico({ largura: 1536, altura: 1024, bytes: 2000, exifNoComentario: true }), /jpeg_segmento_proibido/],
    ["GPS no comentario", jpegSintetico({ largura: 1536, altura: 1024, bytes: 2000, gpsNoComentario: true }), /jpeg_segmento_proibido/],
    ["APP13", jpegSintetico({ largura: 1536, altura: 1024, bytes: 2000, app13: true }), /jpeg_segmento_proibido/],
    ["sem EOI", jpegSintetico({ largura: 1536, altura: 1024, bytes: 2000, semEoi: true }), /jpeg_sem_eoi/],
    ["bytes depois do EOI", jpegSintetico({ largura: 1536, altura: 1024, bytes: 2000, bytesDepoisDoEoi: true }), /jpeg_bytes_apos_eoi/],
    ["lado maior 2049 px (real, no SOF)", jpegSintetico({ largura: 2049, altura: 1024, bytes: 2000 }), /previa_dimensoes/],
    ["dimensoes diferentes das declaradas", jpegSintetico({ largura: 1500, altura: 1000, bytes: 2000 }), /previa_dimensoes/],
  ];
  for (const [nome, bytes, esperado] of casos) {
    const { fotoId } = await comReserva(app, g.galeriaId, { alta: 3000, previa: bytes.length, miniatura: 900 });
    const p = await putHttp(app, app.cookieA, g.galeriaId, fotoId, "previa", bytes);
    assert.equal(p.status, 422, `${nome}: ${p.status}`);
    assert.match((p.json as { erro: string }).erro, esperado, nome);
    assert.equal((await app.priv<{ estado: string }>("select estado from objeto where foto_id = $1 and variante = 'previa'", [fotoId]))[0].estado, "reservado");
  }
  // miniatura: lado maior > 400 px recusado; EXIF recusado; a boa e aceita (controle)
  const { fotoId, trio } = await comReserva(app, g.galeriaId, { alta: 3000, previa: 2000, miniatura: 900 }, 9);
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, fotoId, "miniatura", jpegSintetico({ largura: 401, altura: 200, bytes: 900 }))).status, 422);
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, fotoId, "miniatura", jpegSintetico({ largura: 400, altura: 200, bytes: 900, app1: true }))).status, 422);
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, fotoId, "miniatura", trio.miniatura)).status, 200, "controle: a miniatura valida passa");
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, fotoId, "previa", trio.previa)).status, 200, "controle: a previa valida passa (1536x1024)");
});

test("criterio 4: previa/miniatura acima do limite de bytes (0,6 MB / 60 KB) e arquivo maior que o RESERVADO sao recusados; bytes contados pelo FLUXO, sem Content-Length", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  // declarar acima do teto da variante: recusado na reserva
  const r = (extra: Record<string, unknown>) => app.pedirCru(`/galerias/${g.galeriaId}/fotos`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: JSON.stringify({ nome: "a.jpg", largura: 1536, altura: 1024, semente: 1, bytes: { alta: 3000, previa: 1000, miniatura: 1000, ...extra } }) });
  assert.equal((await r({ previa: 600_001 })).status, 413); assert.equal((await r({ miniatura: 60_001 })).status, 413);
  assert.equal((await r({ previa: 600_000, miniatura: 60_000 })).status, 201, "exatamente no teto passa");
  // enviar MAIS do que o reservado: corpo em fluxo (sem content-length), cortado
  const { fotoId, objetos } = await comReserva(app, g.galeriaId, { alta: 3000, previa: 2000, miniatura: 900 }, 3);
  const grande = jpegSintetico({ largura: 1536, altura: 1024, bytes: 9000 });
  const p = await putHttp(app, app.cookieA, g.galeriaId, fotoId, "previa", fluxoEmPedacos(grande, 700));
  assert.equal(p.status, 413); assert.equal((p.json as { erro: string }).erro, "acima_do_reservado");
  assert.equal(await app.armazenamento.tamanhoReal(objetos.previa.id), null, "nada gravado");
  const alta = jpegSintetico({ largura: 6000, altura: 4000, bytes: 7000 });
  const pa = await putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", fluxoEmPedacos(alta, 500));
  assert.equal(pa.status, 413); assert.equal(await app.armazenamento.tamanhoReal(objetos.alta.id), null);
  // content-length MENTIROSO (menor que o corpo): a protecao e o fluxo, nao o cabecalho
  const mentira = await putHttp(app, app.cookieA, g.galeriaId, fotoId, "previa", fluxoEmPedacos(grande, 700), { cabecalhos: { "content-length": "10" } });
  assert.equal(mentira.status, 413);
  assert.equal(await app.armazenamento.tamanhoReal(objetos.previa.id), null);
  // menor que o reservado e aceito e a cota recebe o tamanho REAL
  const antes = Number((await cota(app)).usado_bytes);
  const menor = jpegSintetico({ largura: 1536, altura: 1024, bytes: 1500 });
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, fotoId, "previa", menor)).status, 200);
  assert.equal(await app.armazenamento.tamanhoReal(objetos.previa.id), 1500);
  assert.equal(Number((await cota(app)).usado_bytes) - antes, 1500, "a cota soma o tamanho real (1500), nao o reservado (2000)");
});

test("alta: assinatura no inicio e marcador de fim (EOI) conferidos pelo proprio fluxo (sem guardar em memoria); sem EOI e recusada e nada fica gravado", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const { fotoId, objetos } = await comReserva(app, g.galeriaId);
  const semFim = jpegSintetico({ largura: 6000, altura: 4000, bytes: 3000, semEoi: true });
  const a = await putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", fluxoEmPedacos(semFim, 400));
  assert.equal(a.status, 422); assert.equal((a.json as { erro: string }).erro, "jpeg_sem_eoi");
  const html = await putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", fluxoEmPedacos(bytesDe("<html>" + "a".repeat(2900)), 400));
  assert.equal(html.status, 422); assert.equal((html.json as { erro: string }).erro, "jpeg_assinatura");
  assert.equal(await app.armazenamento.tamanhoReal(objetos.alta.id), null);
  // alta com EXIF e permitida (e o arquivo original da fotografa; a cliente nunca o recebe antes da entrega)
  const comExif = jpegSintetico({ largura: 6000, altura: 4000, bytes: 3000, app1: true });
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", fluxoEmPedacos(comExif, 400))).status, 200);
});

test("pendencia da revisao G02: DOIS ENVIOS SIMULTANEOS do mesmo arquivo (mesma chave): so um vence, a cota conta uma vez e o conteudo e inteiro", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const { fotoId, objetos } = await comReserva(app, g.galeriaId, { alta: 6000, previa: 2000, miniatura: 900 });
  const A = jpegSintetico({ largura: 6000, altura: 4000, bytes: 6000, semente: 1 });
  const B = jpegSintetico({ largura: 6000, altura: 4000, bytes: 6000, semente: 2 });
  const rs = await Promise.all([putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", fluxoEmPedacos(A, 100)), putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", fluxoEmPedacos(B, 100))]);
  const codigos = rs.map((r) => r.status).sort();
  assert.deepEqual(codigos, [200, 409], JSON.stringify(rs));
  const vencedor = rs[0].status === 200 ? A : B;
  const gravado = await app.armazenamento.ler(objetos.alta.id);
  const lido = new Uint8Array(await new Response(gravado!.fluxo).arrayBuffer());
  assert.deepEqual(lido, vencedor, "conteudo inteiro e do vencedor, sem mistura");
  const [o] = await app.priv<{ sha256: string; bytes: string; estado: string }>("select sha256, bytes, estado from objeto where id = $1", [objetos.alta.id]);
  assert.deepEqual([o.estado, Number(o.bytes), o.sha256], ["gravado", 6000, await hex(vencedor)]);
  assert.deepEqual(await cota(app), { usado_bytes: "6000", reservado_bytes: "2900" }, "a cota contou o arquivo uma unica vez");
  // reenviar o que ja foi enviado e recusado
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", A)).status, 409);
});

test("criterio 5 e 6: PROGRESSO por arquivo e REENVIO so do que falhou; lote de 40 com 1 falha forcada termina com 40 enviadas (protocolo, imagens sinteticas)", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const trios = Array.from({ length: 40 }, (_, i) => trioDeFoto(i + 1, { alta: 4000 + i, previa: 2000, miniatura: 900 }));
  type Item = { i: number; fotoId?: string; feitos: Set<string>; estado: "aguardando" | "enviada" | "falhou"; tentativas: number; erro?: string };
  const itens: Item[] = trios.map((_, i) => ({ i, feitos: new Set(), estado: "aguardando", tentativas: 0 }));
  const FALHA_FORCADA = 17;
  const envios: string[] = [];
  const rodar = async (it: Item) => {
    it.tentativas++;
    try {
      if (!it.fotoId) {
        const r = await reservarHttp(app, app.cookieA, g.galeriaId, trios[it.i], it.i + 1);
        if (r.status !== 201) throw new Error(`reserva ${r.status}`);
        it.fotoId = (r.json as { foto: { id: string } }).foto.id;
      }
      for (const v of ["alta", "previa", "miniatura"] as const) {
        if (it.feitos.has(v)) continue;
        // falha forcada UMA vez: a conexao cai no meio da alta da foto 17 (fluxo com erro)
        let corpo: Uint8Array | ReadableStream<Uint8Array> = trios[it.i][v];
        if (it.i === FALHA_FORCADA && it.tentativas === 1 && v === "alta") {
          let n = 0;
          corpo = new ReadableStream<Uint8Array>({ pull(c) { n++; if (n === 3) c.error(new Error("conexao caiu")); else c.enqueue(trios[it.i].alta.slice(n * 100, n * 100 + 100)); } });
        }
        const p = await putHttp(app, app.cookieA, g.galeriaId, it.fotoId, v, corpo).catch((e) => ({ status: 0, json: { mensagem: String(e) } }));
        if (p.status !== 200) throw new Error(`${v}: ${p.status}`);
        it.feitos.add(v); envios.push(`${it.i}:${v}`);
      }
      const c = await app.pedirCru(`/galerias/${g.galeriaId}/fotos/${it.fotoId}/concluir`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}" });
      if (c.status !== 200) throw new Error(`concluir ${c.status}`);
      it.estado = "enviada";
    } catch (e) { it.estado = "falhou"; it.erro = (e as Error).message; }
  };
  for (const it of itens) await rodar(it);
  const falhas = itens.filter((x) => x.estado === "falhou");
  assert.deepEqual(falhas.map((x) => x.i), [FALHA_FORCADA], "so a foto com falha forcada falhou");
  assert.equal(itens.filter((x) => x.estado === "enviada").length, 39);
  // reenvio SO do que falhou: as outras 39 nao sao tocadas de novo
  const enviosAntes = envios.length;
  for (const it of falhas) { it.estado = "aguardando"; await rodar(it); }
  assert.deepEqual(envios.slice(enviosAntes), [`${FALHA_FORCADA}:alta`, `${FALHA_FORCADA}:previa`, `${FALHA_FORCADA}:miniatura`], "reenviou apenas os 3 arquivos da foto que falhou, na mesma reserva");
  assert.equal(itens.filter((x) => x.estado === "enviada").length, 40, "o lote termina com 40 enviadas");
  const prontas = await app.priv<{ n: number }>("select count(*)::int as n from foto where galeria_id = $1 and estado = 'pronta'", [g.galeriaId]);
  assert.equal(prontas[0].n, 40);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from objeto where galeria_id = $1 and estado = 'gravado'", [g.galeriaId]))[0].n, 120);
  const totalBytes = trios.reduce((s, t) => s + t.alta.length + t.previa.length + t.miniatura.length, 0);
  assert.deepEqual(await cota(app), { usado_bytes: String(totalBytes), reservado_bytes: "0" }, "cota = soma exata, sem reserva sobrando");
  // lista de fotos (JSON) com miniaturas assinadas, na ordem do envio
  const lista = await (await app.pedirCru(`/galerias/${g.galeriaId}/fotos`, { cookie: app.cookieA })).json() as { limite: number; fotos: Array<{ ordem: number; estado: string; miniatura: string | null }> };
  assert.equal(lista.fotos.length, 40); assert.ok(lista.fotos.every((f) => f.estado === "pronta" && /^\/arquivos\//.test(f.miniatura ?? "")));
  assert.deepEqual(lista.fotos.map((f) => f.ordem), Array.from({ length: 40 }, (_, i) => i + 1));
});

test("falhar (desistir): libera a reserva, apaga o que foi gravado, marca 'falhou'; e o limite de fotos da galeria vale na reserva", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await app.priv("update galeria set limite_previas = 2 where id = $1", [g.galeriaId]);
  const { fotoId, trio, objetos } = await comReserva(app, g.galeriaId);
  await putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", trio.alta);
  assert.equal((await app.pedirCru(`/galerias/${g.galeriaId}/fotos/${fotoId}/concluir`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}" })).status, 409, "incompleta nao conclui");
  const f = await app.pedirCru(`/galerias/${g.galeriaId}/fotos/${fotoId}/falhar`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}" });
  assert.equal(f.status, 200);
  assert.deepEqual(await cota(app), { usado_bytes: "0", reservado_bytes: "0" });
  assert.equal(await app.armazenamento.tamanhoReal(objetos.alta.id), null);
  assert.equal((await app.priv<{ estado: string }>("select estado from foto where id = $1", [fotoId]))[0].estado, "falhou");
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, fotoId, "previa", trio.previa)).status, 404, "foto desistida nao recebe arquivos");
  // limite de 2 fotos: as falhadas nao contam; a 3a pronta/enviando e recusada
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1); await enviarFotoHttp(app, app.cookieA, g.galeriaId, 2);
  const r = await reservarHttp(app, app.cookieA, g.galeriaId, trioDeFoto(3), 3);
  assert.equal(r.status, 409); assert.equal((r.json as { erro: string }).erro, "limite_fotos"); assert.match((r.json as { mensagem: string }).mensagem, /limite é 2/);
});

test("envio abandonado ha mais de 2 horas devolve a reserva ao proximo pedido (nao trava a cota)", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const { fotoId, trio, objetos } = await comReserva(app, g.galeriaId);
  await putHttp(app, app.cookieA, g.galeriaId, fotoId, "alta", trio.alta);
  await app.priv("update foto set criado_em = now() - interval '3 hours' where id = $1", [fotoId]);
  assert.deepEqual(await cota(app), { usado_bytes: "3000", reservado_bytes: "2900" });
  await comReserva(app, g.galeriaId, { alta: 1000, previa: 800, miniatura: 500 }, 5);
  assert.deepEqual(await cota(app), { usado_bytes: "0", reservado_bytes: "2300" }, "a foto abandonada foi liberada e a nova reservou o dela");
  assert.equal(await app.armazenamento.tamanhoReal(objetos.alta.id), null, "e o arquivo dela foi apagado");
});

test("seguranca da API de envio: sem sessao 401 (JSON), origem estranha 403, formulario no lugar de JSON 400, outro estudio/galeria 404, variante invalida 404", async () => {
  const app = await montarApp();
  const gA = await galeriaPronta(app, app.cookieA);
  const gB = await galeriaPronta(app, app.cookieB, "Zeferina Beta", "2027-06-10");
  const { fotoId, trio } = await comReserva(app, gA.galeriaId);
  const url = `/galerias/${gA.galeriaId}/fotos`;
  assert.equal((await app.pedirCru(url, { metodo: "POST", tipo: "application/json", corpo: "{}" })).status, 401);
  assert.equal((await app.pedirCru(`${url}/${fotoId}/previa`, { metodo: "PUT", tipo: "image/jpeg", corpo: trio.previa as BodyInit })).status, 401);
  assert.equal((await app.pedirCru(url, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}", origin: "http://evil.example" })).status, 403);
  assert.equal((await app.pedirCru(`${url}/${fotoId}/previa`, { metodo: "PUT", cookie: app.cookieA, tipo: "image/jpeg", corpo: trio.previa as BodyInit, origin: null })).status, 403, "sem Origin nem Referer");
  assert.equal((await app.pedirCru(url, { metodo: "POST", cookie: app.cookieA, tipo: "application/x-www-form-urlencoded", corpo: "nome=x" })).status, 400, "formulario simples (CSRF) nao e JSON");
  assert.equal((await app.pedirCru(url, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{nao e json" })).status, 400);
  // B tentando usar a galeria/foto de A
  assert.equal((await putHttp(app, app.cookieB, gA.galeriaId, fotoId, "previa", trio.previa)).status, 404);
  assert.equal((await reservarHttp(app, app.cookieB, gA.galeriaId, trio)).status, 404);
  assert.equal((await app.pedirCru(url, { cookie: app.cookieB })).status, 404);
  // a foto de A com o id da galeria de B (mistura de ids): 404
  assert.equal((await putHttp(app, app.cookieA, gB.galeriaId, fotoId, "previa", trio.previa)).status, 404);
  assert.equal((await putHttp(app, app.cookieB, gB.galeriaId, fotoId, "previa", trio.previa)).status, 404);
  // variante invalida e metodos
  assert.equal((await app.pedirCru(`${url}/${fotoId}/original`, { metodo: "PUT", cookie: app.cookieA, tipo: "image/jpeg", corpo: trio.previa as BodyInit })).status, 404);
  assert.equal((await app.pedirCru(`${url}/${fotoId}/previa`, { metodo: "DELETE", cookie: app.cookieA })).status, 405);
  assert.equal((await app.pedirCru(`${url}/${fotoId}/previa`, { cookie: app.cookieA })).status, 405);
  assert.equal((await app.pedirCru(`${url}/${fotoId}/concluir`, { cookie: app.cookieA })).status, 405);
  // ids de estudio/galeria no corpo da reserva sao ignorados
  const r = await app.pedirCru(url, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: JSON.stringify({ nome: "../../x.jpg", largura: 1536, altura: 1024, semente: 3, bytes: { alta: 3000, previa: 2000, miniatura: 900 }, estudio_id: app.estudioB, galeria_id: gB.galeriaId }) });
  assert.equal(r.status, 201);
  const nova = (await r.json() as { foto: { id: string } }).foto.id;
  const [linha] = await app.priv<{ estudio_id: string; galeria_id: string; nome_exibicao: string }>("select estudio_id, galeria_id, nome_exibicao from foto where id = $1", [nova]);
  assert.deepEqual([linha.estudio_id, linha.galeria_id, linha.nome_exibicao], [app.estudioA, gA.galeriaId, "x.jpg"], "estudio/galeria da sessao e da URL; nome sem caminho");
});
