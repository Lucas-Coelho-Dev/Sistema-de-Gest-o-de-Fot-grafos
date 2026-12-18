// G17-08 (TSK-0078): regressoes dos achados da QA. Cada ataque tem seu teste: recursos Photoshop 0x0422/0x0423/0x0424, APP3 Meta com TIFF/GPS,
// COM com coordenadas (DMS em UTF-8 e decimais), pior caso de 0xFF (CPU), MakerNote com GPS, mais a lista branca e o Exif remontado.
import test from "node:test";
import assert from "node:assert/strict";
import { ErroLimpezaGps, LIMITE_SEGMENTOS, limparFluxoJpeg, limparJpegCompleto } from "../src/nucleo/limpeza-gps.ts";
import {
  COMENTARIO_USUARIO, DESCRICAO, FABRICANTE, LENTE, MODELO, RASTROS_GPS, XMP_GPS, app13De, app1Exif, app1Xmp, bytesDe, contem, dadosComprimidos,
  fluxoEmPartes, iptcDados, jpegComGps, juntar, lerTudo, recursoPs, segmento, segmentos, sof0, sos, tagsIfd0, tiff,
} from "./jpeg-gps.ts";

const limpar = async (b: Uint8Array, tam = 65536) => lerTudo(await limparFluxoJpeg(fluxoEmPartes(b, tam)));
const marcadoresDe = (b: Uint8Array) => segmentos(b).lista.map((x) => x.marcador);
function semGps(b: Uint8Array, rotulo: string) {
  for (const le of [false, true]) for (const r of RASTROS_GPS(le)) assert.ok(!contem(b, r), `${rotulo}: valor binario de GPS`);
  for (const t of ["GPSLatitude", "GPSLongitude", "Cidade Ficticia", "Rua Ficticia", "Brasil", "46,38.2W"]) assert.ok(!contem(b, t), `${rotulo}: ${t}`);
}
const so = (extras: Uint8Array[], mais: Parameters<typeof jpegComGps>[0] = {}) => jpegComGps({ exif: false, xmp: false, iptc: false, extras, ...mais });

// ---- achado 1: recursos Photoshop 0x0422, 0x0423 (Exif) e 0x0424 (XMP) ----
test("QA 1) APP13 com recurso 0x0422 (Exif com GPS): sai; sem o IPTC, o segmento inteiro some", async () => {
  const j = so([app13De(recursoPs(0x0422, juntar(bytesDe("Exif\0\0"), tiff({ texto: true }))))]);
  const fora = await limpar(j.bytes);
  semGps(fora, "0x0422");
  assert.ok(!marcadoresDe(fora).includes(0xed));
});
test("QA 1) APP13 com recurso 0x0423 (Exif com GPS): sai", async () => {
  const fora = await limpar(so([app13De(recursoPs(0x0423, juntar(bytesDe("Exif\0\0"), tiff({ le: true, texto: true }))))]).bytes);
  semGps(fora, "0x0423");
});
test("QA 1) APP13 com recurso 0x0424 (XMP com GPS e cidade): sai", async () => {
  const fora = await limpar(so([app13De(recursoPs(0x0424, bytesDe(XMP_GPS)))]).bytes);
  semGps(fora, "0x0424");
});
test("QA 1) APP13 misto: so o 0x0404 (IPTC) fica, limpo; 0x0422, 0x0423, 0x0424 e outros (ex.: 0x040C miniatura) saem", async () => {
  const mix = app13De(recursoPs(0x0422, juntar(bytesDe("Exif\0\0"), tiff())), recursoPs(0x0404, iptcDados()), recursoPs(0x0424, bytesDe(XMP_GPS)), recursoPs(0x040c, bytesDe("MINIATURA-FICT-Rua Ficticia")), recursoPs(0x0423, juntar(bytesDe("Exif\0\0"), tiff())));
  const fora = await limpar(so([mix]).bytes);
  semGps(fora, "misto");
  assert.ok(contem(fora, "Fotografa Ficticia"), "o autor do IPTC fica");
  assert.ok(!contem(fora, "MINIATURA-FICT"), "recurso 0x040C saiu");
  assert.ok(!contem(fora, "Legenda"), "a legenda do IPTC (2:120) foi zerada");
});
test("QA 1) APP13 malformado (tamanho de recurso acima do segmento, IPTC com tamanho estendido): segmento descartado", async () => {
  const ruim = segmento(0xed, juntar(bytesDe("Photoshop 3.0\0"), bytesDe("8BIM"), [4, 4, 0, 0, 0, 0, 0xff, 0xf0], bytesDe("Cidade Ficticia")));
  semGps(await limpar(so([ruim]).bytes), "recurso grande");
  const estendido = app13De(recursoPs(0x0404, juntar([0x1c, 2, 90, 0x80, 0x04], bytesDe("Cidade Ficticia"))));
  semGps(await limpar(so([estendido]).bytes), "tamanho estendido");
});

// ---- lista branca: APP3 Meta (Kodak) com TIFF/GPS e demais APPn ----
test("QA 3) APP3 'Meta' com TIFF e GPS sai; qualquer outro APPn (APP4..APP12, APP15, MPF no APP2, JFXX com miniatura JPEG) tambem", async () => {
  const tf = tiff({ texto: true });
  const extras = [
    segmento(0xe3, juntar(bytesDe("Meta\0\0"), tf)),
    segmento(0xe4, juntar(bytesDe("Exif\0\0"), tf)), segmento(0xe5, tf), segmento(0xec, bytesDe("Ducky Rua Ficticia")), segmento(0xef, bytesDe("GPSLatitude")),
    segmento(0xe2, juntar(bytesDe("MPF\0"), tf)),
    segmento(0xe0, juntar(bytesDe("JFXX\0"), [0x10], app1Exif(tf))),
  ];
  const fora = await limpar(so(extras).bytes);
  semGps(fora, "APPn");
  assert.deepEqual(marcadoresDe(fora).filter((m) => m >= 0xe0 && m <= 0xef), [0xe0, 0xe2], "ficam so JFIF e o ICC");
});
test("QA 3) o que a lista branca mantem: JFIF, ICC_PROFILE, Adobe, DRI, DQT/DHT, SOF, SOS e os bytes comprimidos identicos", async () => {
  const dri = segmento(0xdd, Uint8Array.of(0, 8));
  const j = so([dri, segmento(0xee, bytesDe("Adobe\0\x64\0\0\0\0\x01"))]);
  const fora = await limpar(j.bytes);
  const m = marcadoresDe(fora);
  for (const esperado of [0xe0, 0xe2, 0xee, 0xdd, 0xc0, 0xda]) assert.ok(m.includes(esperado), `falta ${esperado.toString(16)}`);
  assert.deepEqual(fora, j.bytes, "so segmentos permitidos: identico");
});

// ---- achado 2 (media): COM com coordenadas ----
test("QA 2) COM com coordenadas em graus/minutos UTF-8 e em decimais: todo COM sai", async () => {
  for (const com of ["Local: 23\u00b033'S 46\u00b038'W", "23\u00b0 33\u2032 S, 46\u00b0 38\u2032 W", "foto -23.55, -46.63", "-23.5505;-46.6333", "https://maps.example/?q=-23.5505,-46.6333", "Ensaio"]) {
    const fora = await limpar(so([], { com }).bytes);
    assert.ok(!marcadoresDe(fora).includes(0xfe), `COM "${com}" saiu`);
    assert.ok(!contem(fora, com.slice(0, 6)));
  }
});

// ---- Exif remontado: MakerNote, UserComment, ImageDescription, Artist, miniatura, GPS ----
test("QA 4) MakerNote com GPS, UserComment, ImageDescription, Artist e miniatura saem; orientacao, camera, lente, exposicao e data ficam", async () => {
  for (const le of [false, true]) {
    const j = jpegComGps({ xmp: false, iptc: false, tiff: { le, texto: true, miniatura: true, orientacao: 8 } });
    assert.ok(contem(j.bytes, "Maker") && contem(j.bytes, DESCRICAO) && contem(j.bytes, COMENTARIO_USUARIO.slice(0, 10)), "o original tem tudo");
    const fora = await limpar(j.bytes, 13);
    semGps(fora, "exif remontado");
    for (const t of ["Maker", DESCRICAO, COMENTARIO_USUARIO.slice(0, 10), "Fulana Ficti", "ASCII"]) assert.ok(!contem(fora, t), `sobrou ${t}`);
    assert.ok(contem(fora, FABRICANTE) && contem(fora, MODELO) && contem(fora, LENTE) && contem(fora, "2027:03:10 10:00:00"), "camera, lente e data ficam");
    const tags = tagsIfd0(fora);
    assert.equal(tags.get(0x0112), 8, "orientacao fica");
    assert.deepEqual([...tags.keys()], [0x010f, 0x0110, 0x0112, 0x8769], "IFD0 so com as tags permitidas, em ordem");
    // o Exif de saida e menor que o original e nao tem miniatura (nenhum JPEG aninhado)
    const exifFora = segmentos(fora).lista.find((x) => x.marcador === 0xe1)!;
    assert.ok(exifFora.tam < 300, `Exif remontado pequeno (${exifFora.tam})`);
    assert.equal(indiceSoi(fora.subarray(exifFora.ini + 4, exifFora.ini + exifFora.tam)), -1, "sem miniatura JPEG dentro do Exif");
  }
});
const indiceSoi = (b: Uint8Array) => { for (let i = 0; i + 2 < b.length; i++) if (b[i] === 0xff && b[i + 1] === 0xd8 && b[i + 2] === 0xff) return i; return -1; };

// ---- achado de CPU: pior caso de 0xFF e afins (tempo LINEAR) ----
const SEGUNDOS = 5000;
async function cronometrar(b: Uint8Array, tam: number) {
  const t = performance.now();
  let resultado: "ok" | "recusado" = "ok";
  try { await limparJpegCompleto(fluxoEmPartes(b, tam), b.length); } catch (e) { assert.ok(e instanceof ErroLimpezaGps); resultado = "recusado"; }
  return { ms: performance.now() - t, resultado };
}
for (const n of [100_000, 3_000_000]) {
  test(`QA 5) ${n} bytes 0xFF de preenchimento antes do SOS: rapido (nao quadratico) e a foto sai igual`, async () => {
    const b = juntar([0xff, 0xd8], new Uint8Array(n).fill(0xff), [0xff, 0xe0, 0, 4, 0, 0], sof0(), sos(), dadosComprimidos(100), [0xff, 0xd9]);
    const t = performance.now();
    const fora = await limpar(b, 65536);
    assert.ok(performance.now() - t < 2000, `levou ${Math.round(performance.now() - t)} ms`);
    assert.deepEqual(fora.subarray(fora.length - 102), b.subarray(b.length - 102), "bytes comprimidos e EOI identicos");
    assert.ok(fora.length < 400, "o preenchimento nao e repassado");
  });
}
test("QA 5) pior caso de 25 MB: preenchimento 0xFF, 0xFF dentro do scan, segmentos minusculos e entrega em pedacos de 1 KB terminam em poucos segundos", async () => {
  const MB25 = 25 * 1024 * 1024;
  // (a) 25 MB de 0xFF antes do SOS: recusado pelo teto de leitura do cabecalho, sem varrer o resto
  const a = await cronometrar(juntar([0xff, 0xd8], new Uint8Array(MB25).fill(0xff)), 65536);
  assert.equal(a.resultado, "recusado"); assert.ok(a.ms < SEGUNDOS, `25 MB de FF: ${Math.round(a.ms)} ms`);
  // (b) 7 MB de 0xFF (abaixo do teto) e depois uma foto valida: passa, rapido
  const b7 = juntar([0xff, 0xd8], new Uint8Array(7 * 1024 * 1024).fill(0xff), sof0(), sos(), dadosComprimidos(1000), [0xff, 0xd9]);
  const bb = await cronometrar(b7, 4096);
  assert.equal(bb.resultado, "ok"); assert.ok(bb.ms < SEGUNDOS, `7 MB de FF em pedacos de 4 KB: ${Math.round(bb.ms)} ms`);
  // (c) 25 MB de segmentos APP3 de 4 bytes (todos descartados): estoura o teto de segmentos, rapido
  const seg4 = Uint8Array.of(0xff, 0xe3, 0, 2);
  const c = new Uint8Array(2 + Math.floor(MB25 / 4) * 4); c[0] = 0xff; c[1] = 0xd8; for (let i = 2; i + 4 <= c.length; i += 4) c.set(seg4, i);
  const rc = await cronometrar(c, 65536);
  assert.equal(rc.resultado, "recusado"); assert.ok(rc.ms < SEGUNDOS, `25 MB de segmentos: ${Math.round(rc.ms)} ms`);
  assert.ok(LIMITE_SEGMENTOS <= 10_000);
  // (d) scan de 25 MB feito so de FF 00 e RSTn (pior caso do varredor de scan)
  const scan = new Uint8Array(MB25);
  for (let i = 0; i + 2 <= scan.length; i += 2) { scan[i] = 0xff; scan[i + 1] = i % 64 === 0 ? 0xd0 + ((i >> 6) & 7) : 0x00; }
  const d = juntar([0xff, 0xd8], sof0(), sos(), scan, [0xff, 0xd9]);
  const rd = await cronometrar(d, 65536);
  assert.equal(rd.resultado, "ok"); assert.ok(rd.ms < SEGUNDOS, `25 MB de FF00/RST: ${Math.round(rd.ms)} ms`);
  // (e) scan de 25 MB so de 0xFF
  const e = juntar([0xff, 0xd8], sof0(), sos(), new Uint8Array(MB25).fill(0xff), [0xff, 0xd9]);
  const re = await cronometrar(e, 65536);
  assert.ok(re.ms < SEGUNDOS, `25 MB de FF no scan: ${Math.round(re.ms)} ms`);
  // (f) um segmento de 64 KB entregue byte a byte (1 byte por pedaco) e muitos pedacos de 1 KB: sem copia quadratica
  const grande = juntar([0xff, 0xd8], segmento(0xe2, juntar(bytesDe("ICC_PROFILE\0"), new Uint8Array(65_000))), sof0(), sos(), dadosComprimidos(200_000), [0xff, 0xd9]);
  const rf = await cronometrar(grande, 1);
  assert.equal(rf.resultado, "ok"); assert.ok(rf.ms < SEGUNDOS, `pedacos de 1 byte: ${Math.round(rf.ms)} ms`);
});
test("QA 5) mais segmentos que o teto: recusado; segmentos descartados nao acumulam saida", async () => {
  const muitos = juntar([0xff, 0xd8], ...Array.from({ length: LIMITE_SEGMENTOS + 10 }, () => segmento(0xe3, new Uint8Array(4))), sof0(), sos(), dadosComprimidos(50), [0xff, 0xd9]);
  await assert.rejects(limparFluxoJpeg(fluxoEmPartes(muitos, 4096)), ErroLimpezaGps);
});

// ---- XMP: texto livre ----
test("XMP: dc:description, exif:UserComment e photoshop:Headline tambem viram espacos; creditos e modelo ficam", async () => {
  const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" photoshop:Headline="ManchetePraia" photoshop:Credit="CreditoFict" exif:UserComment="ComentarioCasa"><dc:description><rdf:Alt><rdf:li xml:lang="x-default">DescricaoRuaFict</rdf:li></rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta>`;
  const fora = await limpar(jpegComGps({ exif: false, xmp: false, iptc: false, extras: [app1Xmp(xmp)] }).bytes);
  for (const t of ["ManchetePraia", "ComentarioCasa", "DescricaoRuaFict"]) assert.ok(!contem(fora, t), t);
  assert.ok(contem(fora, "CreditoFict"));
});
