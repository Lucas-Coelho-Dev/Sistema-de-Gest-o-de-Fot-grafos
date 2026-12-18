// G17-08 (DEC-0027, TSK-0078): a foto em ALTA sai sem localizacao. Quatro provas do criterio de aceite:
//  1) Exif + XMP (+ IPTC, miniatura do Exif) com GPS saem sem localizacao;  2) orientacao, camera, ICC e os bytes comprimidos ficam IDENTICOS;
//  3) foto gravada ANTES da mudanca (bytes originais no armazenamento) tambem sai limpa, pela rota real /arquivos;
//  4) arquivos malformados nunca derrubam o servidor e nunca saem com GPS.
// Imagens 100% sinteticas (test/jpeg-gps.ts). O servidor real (porta 4341) esta em limpeza-gps-servidor.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { ErroLimpezaGps, LIMITE_CABECALHO, limparFluxoJpeg } from "../src/nucleo/limpeza-gps.ts";
import { abrirSessao, gerarLink, type App } from "./ajuda-cliente.ts";
import { criarGaleriaHttp, putHttp, reservarHttp, semearEnsaio } from "./ajuda-galeria.ts";
import { montarApp } from "./ajuda-app.ts";
import { trioDeFoto } from "./jpeg-sintetico.ts";
import { api } from "./ajuda-cliente.ts";
import { FABRICANTE, MODELO, RASTROS_GPS, app1Exif, app1Xmp, app2Icc, bytesDe, contem, dadosComprimidos, fluxoEmPartes, jpegComGps, juntar, lerTudo, segmentos, segmento, sof0, sos, tagsIfd0, tiff, indiceDe } from "./jpeg-gps.ts";

/** Leitor independente: ha ponteiro de GPS (0x8825) em algum IFD do Exif da saida? Segue IFD0, IFD1 e o IFD do Exif, com limites. */
function ifdTemGps(b: Uint8Array): boolean {
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const m = b[i + 1]; const tam = (b[i + 2] << 8) | b[i + 3];
    if (m === 0xda || m === 0xd9) return false;
    if (m === 0xe1 && String.fromCharCode(...b.subarray(i + 4, i + 8)) === "Exif" && i + 2 + tam <= b.length) {
      const t = b.subarray(i + 10, i + 2 + tam);
      if (t.length < 8) return false;
      const le = t[0] === 0x49; const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
      const fila = [dv.getUint32(4, le)]; const vistos = new Set<number>();
      while (fila.length && vistos.size < 8) {
        const off = fila.shift()!;
        if (off === 0 || vistos.has(off) || off + 2 > t.length) continue;
        vistos.add(off);
        const n = dv.getUint16(off, le);
        for (let k = 0; k < n && off + 2 + k * 12 + 12 <= t.length; k++) {
          const e = off + 2 + k * 12; const tag = dv.getUint16(e, le);
          if (tag === 0x8825) return true;
          if (tag === 0x8769) fila.push(dv.getUint32(e + 8, le));
        }
        if (off + 2 + n * 12 + 4 <= t.length) fila.push(dv.getUint32(off + 2 + n * 12, le));
      }
    }
    i += 2 + tam;
  }
  return false;
}
const limpar = async (b: Uint8Array, tam = 4096) => lerTudo(await limparFluxoJpeg(fluxoEmPartes(b, tam)));
const TEXTOS_GPS = ["GPSLatitude", "GPSLongitude", "GPSAltitude", "Cidade Ficticia", "Estado Ficticio", "Rua Ficticia", "Brasil"];
/** Nenhum rastro de localizacao em nenhum lugar dos bytes: valores binarios do GPS (BE e LE), textos do XMP/IPTC e nomes de campo. */
function semLocalizacao(b: Uint8Array, rotulo = "") {
  for (const le of [false, true]) for (const r of RASTROS_GPS(le)) assert.ok(!contem(b, r), `${rotulo}: sobrou valor binario de GPS (le=${le})`);
  for (const t of TEXTOS_GPS) assert.ok(!contem(b, t), `${rotulo}: sobrou "${t}"`);
}

// ---------------------------------------------------------------------------------------------
// 1) GPS do Exif e do XMP (e equivalentes) saem
// ---------------------------------------------------------------------------------------------
for (const le of [false, true]) {
  test(`1) alta com GPS no Exif (${le ? "little" : "big"}-endian), na miniatura do Exif, no XMP e no IPTC sai sem nenhuma localizacao`, async () => {
    const j = jpegComGps({ tiff: { le, miniatura: true } });
    semLocalizacaoPresente(j.bytes);
    const fora = await limpar(j.bytes);
    semLocalizacao(fora, "saida");
    assert.ok(!tagsIfd0(fora).has(0x8825), "o ponteiro de GPS saiu do IFD0");
  });
}
function semLocalizacaoPresente(b: Uint8Array) { // o teste so vale se o original TEM tudo isso
  assert.ok(contem(b, RASTROS_GPS(false)[0]) || contem(b, RASTROS_GPS(true)[0]));
  for (const t of TEXTOS_GPS) assert.ok(contem(b, t), `o original precisa conter ${t}`);
}

test("1) XMP: prefixo diferente do usual, aspas simples, elemento aninhado e campos de local do IPTC no XMP tambem saem", async () => {
  const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:ex="http://ns.adobe.com/exif/1.0/" xmlns:ps='http://ns.adobe.com/photoshop/1.0/' ex:GPSLatitude='LATFICT' ps:City='CidadeFict' ps:Credit='CreditoFict'><ex:GPSLongitude>LONFICT</ex:GPSLongitude></rdf:Description></rdf:RDF></x:xmpmeta>`;
  const j = jpegComGps({ exif: false, xmp: false, iptc: false, extras: [app1Xmp(xmp)] });
  const fora = await limpar(j.bytes);
  for (const t of ["LATFICT", "LONFICT", "CidadeFict", "GPSLatitude", "GPSLongitude"]) assert.ok(!contem(fora, t), `sobrou ${t}`);
  assert.ok(contem(fora, "CreditoFict"), "o resto do XMP fica");
  assert.equal(fora.length, j.bytes.length, "mesmo tamanho: nada deslocou");
});

test("1) lista branca: todo COM, XMP estendido, APP1 desconhecido e outros APPn saem; ICC, Adobe, JFIF e IPTC limpo ficam", async () => {
  for (const com of ["GPS 23.5505S 46.6333W", "Ensaio de teste", "Local: 23\u00b033'S 46\u00b038'W", "foto -23.55, -46.63"]) {
    const fora = await limpar(jpegComGps({ exif: false, xmp: false, iptc: false, com }).bytes);
    assert.ok(!contem(fora, com.slice(0, 8)), `COM "${com}" nao pode sair`);
    assert.ok(!segmentos(fora).lista.some((x) => x.marcador === 0xfe));
  }
  const estendido = segmento(0xe1, juntar(bytesDe("http://ns.adobe.com/xmp/extension/\0"), bytesDe("exif:GPSLatitude=\"LATEXT\"")));
  assert.ok(!contem(await limpar(jpegComGps({ exif: false, xmp: false, iptc: false, extras: [estendido] }).bytes), "LATEXT"));
  const adobe = segmento(0xee, bytesDe("Adobe\0\x64\0\0\0\0\x01"));
  const fora = await limpar(jpegComGps({ extras: [adobe] }).bytes);
  const marcadores = segmentos(fora).lista.map((x) => x.marcador);
  assert.ok(marcadores.includes(0xe0) && marcadores.includes(0xe2) && marcadores.includes(0xee) && marcadores.includes(0xed), "JFIF, ICC, Adobe e IPTC ficam");
});

// ---------------------------------------------------------------------------------------------
// 2) Sem perda: orientacao, camera, ICC e bytes comprimidos identicos
// ---------------------------------------------------------------------------------------------
test("2) orientacao, camera (Make/Model/data), perfil ICC, XMP nao-local e os BYTES COMPRIMIDOS ficam identicos ao original (sem recompressao)", async () => {
  const j = jpegComGps({ tiff: { orientacao: 8, miniatura: true }, bytesScan: 200_000 });
  const fora = await limpar(j.bytes, 1000);
  semLocalizacao(fora);
  const o = segmentos(j.bytes), s = segmentos(fora);
  // dados comprimidos (do SOS ate o fim, com o EOI): identicos byte a byte; SOF e SOS idem
  assert.deepEqual(fora.subarray(s.inicioDados), j.bytes.subarray(o.inicioDados), "bytes comprimidos identicos");
  assert.deepEqual(fora.subarray(s.inicioDados), juntar(j.scan, [0xff, 0xd9]));
  for (const m of [0xc0, 0xda]) {
    const a = o.lista.find((x) => x.marcador === m)!, b = s.lista.find((x) => x.marcador === m)!;
    assert.deepEqual(fora.subarray(b.ini, b.ini + b.tam), j.bytes.subarray(a.ini, a.ini + a.tam), `segmento ${m.toString(16)} igual`);
  }
  // ICC identico
  const icc = s.lista.find((x) => x.marcador === 0xe2)!;
  assert.deepEqual(fora.subarray(icc.ini, icc.ini + icc.tam), j.icc);
  // orientacao e camera
  const tags = tagsIfd0(fora);
  assert.equal(tags.get(0x0112), 8, "orientacao preservada");
  assert.ok(contem(fora, FABRICANTE) && contem(fora, MODELO) && contem(fora, "2027:03:10 10:00:00"), "dados da camera preservados");
  assert.ok(tags.has(0x8769), "ponteiro do Exif preservado");
  assert.ok(contem(fora, `tiff:Model="${MODELO}"`) && contem(fora, "Fotografa Ficticia") && contem(fora, 'photoshop:Credit="Estudio Ficticio"'), "XMP/IPTC nao-locais preservados");
  // IFD0 continua valido: 4 entradas em ordem crescente, proximo IFD preservado
  assert.deepEqual([...tags.keys()], [0x010f, 0x0110, 0x0112, 0x8769]);
});

test("2) so segmentos permitidos (JFIF, ICC, imagem): a saida e IDENTICA ao original, byte a byte (qualquer tamanho de pedaco, ate 1 byte)", async () => {
  const j = jpegComGps({ exif: false, xmp: false, iptc: false, bytesScan: 3000 });
  for (const tam of [1, 2, 3, 64, 65536]) assert.deepEqual(await limpar(j.bytes, tam), j.bytes, `pedacos de ${tam}`);
});

test("2) pedacos de 1 byte e de 7 bytes dao a MESMA saida que o arquivo inteiro (marcadores e segmentos cortados entre pedacos)", async () => {
  const j = jpegComGps({ tiff: { miniatura: true }, bytesScan: 4000 });
  const inteiro = await limpar(j.bytes, j.bytes.length);
  for (const tam of [1, 7, 61]) assert.deepEqual(await limpar(j.bytes, tam), inteiro, `pedacos de ${tam}`);
});

test("2) JPEG progressivo: Exif com GPS DEPOIS do primeiro scan tambem e limpo; dados dos dois scans identicos", async () => {
  const scan2 = dadosComprimidos(2000, 9);
  const depois = [app1Exif(tiff()), sos(), scan2];
  const j = jpegComGps({ exif: false, xmp: false, iptc: false, depoisDoScan: depois });
  const fora = await limpar(j.bytes, 513);
  semLocalizacao(fora);
  assert.ok(contem(fora, scan2));
  assert.ok(contem(fora, j.scan));
});

test("2) imagem com dois quadros (MPO): o segundo JPEG tambem e limpo; lixo depois do ultimo EOI e descartado", async () => {
  const segunda = jpegComGps({ bytesScan: 900 }).bytes;
  const j = jpegComGps({ depoisDoScan: [] });
  const arq = juntar(j.bytes, segunda, [0, 0, 0, 7, 7, 7]);
  const fora = await limpar(arq, 777);
  semLocalizacao(fora);
  assert.ok(fora.length < arq.length);
  assert.deepEqual(fora.subarray(fora.length - 2), Uint8Array.of(0xff, 0xd9), "termina no EOI da segunda imagem");
});

// ---------------------------------------------------------------------------------------------
// 4) Malformados: nunca saem com GPS e nunca derrubam
// ---------------------------------------------------------------------------------------------
test("4) Exif truncado, offsets invalidos, ponteiro de GPS fora do arquivo, valor de GPS fora do arquivo e laco de IFD: o segmento e descartado, sem GPS", async () => {
  const bom = tiff();
  const casos: Record<string, Uint8Array> = {
    "exif truncado no meio do IFD0": bom.slice(0, 20),
    "exif truncado dentro do IFD do GPS": bom.slice(0, 300),
    "exif truncado logo depois do valor de latitude": bom.slice(0, 340),
    "ponteiro do GPS fora do arquivo": tiff({ gpsOffsetRuim: 0x7fffff00 }),
    "ponteiro do GPS para dentro do cabecalho": tiff({ gpsOffsetRuim: 2 }),
    "valor de latitude com offset fora do arquivo": tiff({ gpsValorRuim: true }),
    "IFD0 aponta para si mesmo": tiff({ laco: true }),
    "primeiro IFD fora do arquivo": (() => { const t = bom.slice(); new DataView(t.buffer).setUint32(4, 0xfffffff0, false); return t; })(),
    "ordem de bytes invalida": (() => { const t = bom.slice(); t[0] = 0x41; return t; })(),
    "contagem de entradas absurda": (() => { const t = bom.slice(); new DataView(t.buffer).setUint16(8, 0xffff, false); return t; })(),
  };
  for (const [nome, t] of Object.entries(casos)) {
    const j = jpegComGps({ xmp: false, iptc: false, extras: [], exif: false, depoisDoScan: [] });
    // o Exif defeituoso entra antes do SOF
    const arq = juntar(j.bytes.subarray(0, 2), app1Exif(t), j.bytes.subarray(2));
    const fora = await limpar(arq, 100);
    semLocalizacao(fora, nome);
    assert.deepEqual(fora.subarray(segmentos(fora).inicioDados), j.bytes.subarray(segmentos(j.bytes).inicioDados), `${nome}: imagem intacta`);
  }
});

test("4) XMP defeituoso (UTF-16, namespace padrao do exif, comentario com GPS) e IPTC defeituoso: descartados, sem GPS", async () => {
  const utf16 = juntar([0xff, 0xfe], new Uint8Array([...("<x exif:GPSLatitude='LATU16'/>")].flatMap((c) => [c.charCodeAt(0), 0])));
  const casos: Uint8Array[] = [
    segmento(0xe1, juntar(bytesDe("http://ns.adobe.com/xap/1.0/\0"), utf16)),
    app1Xmp(`<rdf:Description xmlns="http://ns.adobe.com/exif/1.0/"><GPSLatitude>LATPAD</GPSLatitude></rdf:Description>`),
    app1Xmp(`<!-- exif:GPSLatitude LATCOM --><x/>`),
    segmento(0xed, juntar(bytesDe("Photoshop 3.0\0"), bytesDe("8BIM"), [4, 4, 0, 0, 0, 0, 0xff, 0xf0], bytesDe("Cidade Ficticia"))), // tamanho maior que o segmento
    segmento(0xe1, bytesDe("Exif\0\0")), // Exif vazio
    segmento(0xe1, bytesDe("OUTRO\0 GPSLatitude Cidade Ficticia")), // APP1 desconhecido
  ];
  for (const c of casos) {
    const fora = await limpar(jpegComGps({ exif: false, xmp: false, iptc: false, extras: [c] }).bytes, 33);
    for (const t of ["LATU16", "LATPAD", "LATCOM", "GPSLatitude", "Cidade Ficticia"]) assert.ok(!contem(fora, t), `sobrou ${t}`);
  }
});

test("4) segmentos gigantes e arquivos truncados: ErroLimpezaGps, nenhum byte entregue; cabecalho acima do teto e recusado sem encher a memoria", async () => {
  const j = jpegComGps();
  // segmento que declara 65535 bytes e o arquivo acaba antes
  const gigante = juntar([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff], bytesDe("Exif\0\0MM"), new Uint8Array(100));
  await assert.rejects(limparFluxoJpeg(fluxoEmPartes(gigante, 50)), ErroLimpezaGps);
  // truncado dentro do cabecalho, antes do primeiro SOS
  await assert.rejects(limparFluxoJpeg(fluxoEmPartes(j.bytes.subarray(0, 300), 64)), ErroLimpezaGps);
  // sem assinatura, vazio, so SOI
  for (const b of [new Uint8Array(0), bytesDe("GIF89a....."), Uint8Array.of(0xff, 0xd8)]) await assert.rejects(limparFluxoJpeg(fluxoEmPartes(b, 4)), ErroLimpezaGps);
  // marcador de tamanho invalido (< 2) e FF 00 onde devia haver marcador
  await assert.rejects(limparFluxoJpeg(fluxoEmPartes(juntar([0xff, 0xd8, 0xff, 0xe1, 0, 1, 0, 0], new Uint8Array(20)), 3)), ErroLimpezaGps);
  await assert.rejects(limparFluxoJpeg(fluxoEmPartes(juntar([0xff, 0xd8, 0xff, 0x00, 0, 1, 0, 0], new Uint8Array(20)), 3)), ErroLimpezaGps);
  // 4,6 MB de segmentos APP2 validos antes de qualquer SOS: passa do teto do cabecalho
  const pesado = juntar([0xff, 0xd8], ...Array.from({ length: 75 }, () => segmento(0xe2, juntar(bytesDe("ICC_PROFILE\0"), new Uint8Array(64_900)))), sof0(), sos(), new Uint8Array(10), [0xff, 0xd9]);
  assert.ok(pesado.length > LIMITE_CABECALHO);
  await assert.rejects(limparFluxoJpeg(fluxoEmPartes(pesado, 65_536)), ErroLimpezaGps);
  // 10 MB de APP1 desconhecidos (todos descartados): memoria constante e termina recusando (sem SOS)
  const lixo = juntar([0xff, 0xd8], ...Array.from({ length: 160 }, () => segmento(0xe1, new Uint8Array(65_000))));
  await assert.rejects(limparFluxoJpeg(fluxoEmPartes(lixo, 65_536)), ErroLimpezaGps);
});

test("4) corpo que quebra DEPOIS do cabecalho (sem EOI, ou fluxo de origem com erro): o fluxo de saida termina em ERRO, nunca como foto completa", async () => {
  const j = jpegComGps({ semEoi: true, bytesScan: 3000 });
  const f = await limparFluxoJpeg(fluxoEmPartes(j.bytes, 500));
  await assert.rejects(lerTudo(f), ErroLimpezaGps);
  const quebrado = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(j.bytes.slice(0, 2500)); }, pull() { throw new Error("disco falhou"); } });
  const g = await limparFluxoJpeg(quebrado);
  await assert.rejects(lerTudo(g), ErroLimpezaGps);
});

test("4) fuzz: 400 arquivos corrompidos (bytes trocados, cortes) nunca lancam erro inesperado e, quando saem, nunca carregam GPS", async () => {
  const base = jpegComGps({ tiff: { miniatura: true }, bytesScan: 600 }).bytes;
  let semente = 12345;
  const rnd = () => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return semente; };
  let saiu = 0, recusou = 0;
  for (let k = 0; k < 400; k++) {
    const c = base.slice();
    const alvos = 1 + (rnd() % 6);
    for (let i = 0; i < alvos; i++) c[rnd() % 700] = rnd() & 255; // mexe no cabecalho (Exif/XMP/IPTC)
    const arq = k % 5 === 0 ? c.subarray(0, rnd() % c.length) : c;
    try {
      const fora = await lerTudo(await limparFluxoJpeg(fluxoEmPartes(arq, 1 + (rnd() % 300))));
      saiu++;
      assert.ok(!ifdTemGps(fora), `caso ${k}: ponteiro de GPS legivel na saida`);
      for (const le of [false, true]) for (const r of RASTROS_GPS(le)) assert.ok(!contem(fora, r), `caso ${k}: valor binario de GPS na saida (o Exif e remontado: nada sobra)`);
      for (const t of ["GPSLatitude", "GPSLongitude", "GPSAltitude"]) assert.ok(!contem(fora, t), `caso ${k}: ${t} na saida`);
    } catch (e) {
      assert.ok(e instanceof ErroLimpezaGps, `caso ${k}: erro inesperado ${(e as Error).message}`);
      recusou++;
    }
  }
  assert.ok(saiu > 20 && recusou > 20, `o fuzz precisa exercitar os dois caminhos (saiu ${saiu}, recusou ${recusou})`);
});

// ---------------------------------------------------------------------------------------------
// Arquivo grande: 26 MB em fluxo, sem alterar nada e sem guardar o arquivo inteiro
// ---------------------------------------------------------------------------------------------
test("2/4) foto de 26 MB passa em fluxo com bytes comprimidos identicos (memoria nao cresce com o tamanho)", async () => {
  const j = jpegComGps({ bytesScan: 26 * 1024 * 1024 });
  const inicio = segmentos(j.bytes).inicioDados;
  const pequena = jpegComGps({ bytesScan: 100 });
  const cabecalhoLimpo = (await limpar(pequena.bytes)).length - 102; // tamanho do cabecalho depois da limpeza (Exif e IPTC remontados)
  const antes = process.memoryUsage().rss;
  const leitor = (await limparFluxoJpeg(fluxoEmPartes(j.bytes, 64 * 1024))).getReader();
  let pos = 0, pico = 0, diferencas = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    if (pos >= cabecalhoLimpo && Buffer.compare(value, j.bytes.subarray(pos - cabecalhoLimpo + inicio, pos - cabecalhoLimpo + inicio + value.length)) !== 0) diferencas++;
    pos += value.length;
    pico = Math.max(pico, process.memoryUsage().rss - antes);
  }
  assert.equal(pos - cabecalhoLimpo, j.bytes.length - inicio, "mesma quantidade de bytes comprimidos");
  assert.equal(diferencas, 0, "bytes comprimidos identicos");
  assert.ok(pico < 150 * 1024 * 1024, `pico de memoria acima do esperado: ${(pico / 1048576).toFixed(0)} MB`);
});

// ---------------------------------------------------------------------------------------------
// 3) Pela ROTA REAL: foto enviada ANTES da mudanca (bytes originais, com GPS, no armazenamento) sai limpa para a cliente
// ---------------------------------------------------------------------------------------------
const FORM = "application/x-www-form-urlencoded";
async function cenarioComAltaCom(altaBytes: Uint8Array, opcoes: { apos?: (app: App, objetoId: string) => Promise<void> } = {}) {
  const app = await montarApp();
  const cookie = app.cookieA;
  const e = await semearEnsaio(app, cookie, "Mariana Souza", "2027-03-10");
  const g = await criarGaleriaHttp(app, cookie, e.ensaioId, { texto_marca: "Marca Ficticia #ABC123" });
  const trio = trioDeFoto(1, { alta: 3000, previa: 2000, miniatura: 900 });
  const trioGps = { ...trio, alta: altaBytes };
  const r = await reservarHttp(app, cookie, g.id, trioGps, 1, { nome: "IMG_0001.jpg" });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const fotoId = (r.json as { foto: { id: string } }).foto.id;
  const objetos = (r.json as { objetos: Record<string, { id: string }> }).objetos;
  for (const v of ["alta", "previa", "miniatura"] as const) {
    const p = await putHttp(app, cookie, g.id, fotoId, v, trioGps[v]);
    assert.equal(p.status, 200, `PUT ${v}: ${JSON.stringify(p.json)}`);
  }
  assert.equal((await app.pedirCru(`/galerias/${g.id}/fotos/${fotoId}/concluir`, { metodo: "POST", cookie, tipo: "application/json", corpo: "{}" })).status, 200);
  await opcoes.apos?.(app, objetos.alta.id);
  assert.equal((await app.pedir(`/galerias/${g.id}/publicar`, { metodo: "POST", cookie, campos: { confirmar_nome: e.nome } })).status, 303);
  const l = await gerarLink(app, g.id);
  const cli = await abrirSessao(app, l);
  const corpo = new URLSearchParams([["acao", "salvar"], ["foto", fotoId]]).toString();
  assert.equal((await app.pedirCru(`/galerias/${g.id}/entrega/marcar`, { metodo: "POST", cookie, tipo: FORM, corpo })).status, 303);
  assert.equal((await app.pedir(`/galerias/${g.id}/entrega/liberar`, { metodo: "POST", cookie, campos: { pagamento_conferido: "1", dias: "20" } })).status, 303);
  const baixar = async () => { const d = await api(app, "entrega", { metodo: "POST", cookie: cli, corpo: { foto_id: fotoId } }); assert.equal(d.status, 201); return app.pedir(d.json.download.link, { cookie: cli }); };
  return { app, g, fotoId, objetoAltaId: objetos.alta.id, cli, baixar };
}

test("3) foto enviada ANTES da mudanca: o armazenamento guarda o original COM GPS e a cliente baixa SEM GPS, pela rota real, com os mesmos bytes de imagem", async () => {
  const j = jpegComGps({ tiff: { miniatura: true }, bytesScan: 2500 });
  const c = await cenarioComAltaCom(j.bytes);
  try {
    // o envio nao altera nada (foto "antiga"): o que esta gravado e o original
    const gravado = await lerTudo((await c.app.armazenamento.ler(c.objetoAltaId))!.fluxo);
    assert.deepEqual(gravado, j.bytes, "armazenamento intacto (sem migracao, sem mexer no hash)");
    semLocalizacaoPresente(gravado);
    const r = await c.baixar();
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="IMG_0001\.jpg"/);
    assert.equal(r.headers.get("content-type"), "image/jpeg");
    const fora = new Uint8Array(await r.arrayBuffer());
    assert.equal(r.headers.get("content-length"), String(fora.length), "content-length exato da foto limpa");
    semLocalizacao(fora, "download");
    assert.deepEqual(fora.subarray(segmentos(fora).inicioDados), j.bytes.subarray(segmentos(j.bytes).inicioDados), "bytes comprimidos identicos");
    assert.equal(tagsIfd0(fora).get(0x0112), 6);
    // de novo (novo clique): mesma saida, e o armazenamento continua intacto
    assert.deepEqual(new Uint8Array(await (await c.baixar()).arrayBuffer()), fora);
    assert.deepEqual(await lerTudo((await c.app.armazenamento.ler(c.objetoAltaId))!.fluxo), j.bytes);
    // HEAD tambem passa pela limpeza (sem corpo)
    const d = await api(c.app, "entrega", { metodo: "POST", cookie: c.cli, corpo: { foto_id: c.fotoId } });
    const h = await c.app.pedir(d.json.download.link, { cookie: c.cli, metodo: "HEAD" });
    assert.equal(h.status, 200);
    assert.equal((await h.arrayBuffer()).byteLength, 0);
  } finally { await c.app.banco.fechar(); }
});

test("4) alta malformada gravada: a rota devolve 404 (mesmo corpo de sempre), o servidor segue respondendo e nenhum byte de GPS vaza", async () => {
  const j = jpegComGps();
  // upload exige SOI/EOI nas pontas: o arquivo que chega ao armazenamento tem a estrutura quebrada por dentro
  const quebrado = juntar(j.bytes.subarray(0, 40), new Uint8Array([0xff, 0xe1, 0xff, 0xff]), bytesDe("Exif\0\0MM\0*"), tiff(), [0xff, 0xd9]);
  const c = await cenarioComAltaCom(quebrado);
  try {
    const d = await api(c.app, "entrega", { metodo: "POST", cookie: c.cli, corpo: { foto_id: c.fotoId } });
    const r = await c.app.pedir(d.json.download.link, { cookie: c.cli });
    assert.equal(r.status, 404);
    const corpo = new Uint8Array(await r.arrayBuffer());
    assert.ok(corpo.length < 64 && !contem(corpo, "GPS"));
    // continua de pe: outra rota responde normalmente
    const lista = await api(c.app, "entrega", { cookie: c.cli });
    assert.equal(lista.status, 200);
  } finally { await c.app.banco.fechar(); }
});

test("4) alta que quebra DEPOIS do cabecalho (armazenamento sem EOI): 404 igual ao de sempre, servidor de pe, nada entregue", async () => {
  const j = jpegComGps({ bytesScan: 3000 });
  const c = await cenarioComAltaCom(j.bytes, {
    apos: async (app, id) => { // troca o gravado por uma versao cortada no meio dos dados (como um arquivo antigo corrompido no disco)
      await app.armazenamento.excluir(id);
      await app.armazenamento.reservar(id, 100_000);
      await app.armazenamento.gravar(id, fluxoEmPartes(j.bytes.subarray(0, j.bytes.length - 500), 1000));
    },
  });
  try {
    const d = await api(c.app, "entrega", { metodo: "POST", cookie: c.cli, corpo: { foto_id: c.fotoId } });
    const r = await c.app.pedir(d.json.download.link, { cookie: c.cli });
    assert.equal(r.status, 404, "falha depois do cabecalho: o MESMO 404, nunca uma foto cortada");
    const corpo = new Uint8Array(await r.arrayBuffer());
    assert.ok(corpo.length < 64 && !contem(corpo, "GPS"));
    assert.equal((await api(c.app, "entrega", { cookie: c.cli })).status, 200, "servidor segue de pe");
  } finally { await c.app.banco.fechar(); }
});

test("sanidade do ajudante: jpegComGps monta estrutura valida (marcadores ate o SOS) e indiceDe acha o que existe", () => {
  const j = jpegComGps();
  const s = segmentos(j.bytes);
  assert.deepEqual(s.lista.map((x) => x.marcador), [0xe0, 0xe1, 0xe1, 0xe2, 0xed, 0xc0, 0xda]);
  assert.ok(indiceDe(j.bytes, "Exif") > 0);
  assert.ok(app2Icc().length > 300);
});
