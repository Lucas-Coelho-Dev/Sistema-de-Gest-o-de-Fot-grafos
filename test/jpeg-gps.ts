// Ajuda de teste (nao e teste) da G17-08: monta JPEGs SINTETICOS com Exif (camera, orientacao, GPS, miniatura com GPS), XMP com
// localizacao, perfil ICC (APP2), IPTC (APP13) e dados comprimidos com byte stuffing e marcadores RST. Valores de GPS INVENTADOS e distintos
// para podermos procurar restos deles nos bytes entregues.
const enc = new TextEncoder();
export const bytesDe = (s: string) => enc.encode(s);
export const juntar = (...p: Array<Uint8Array | number[]>) => { const t = p.reduce((a, x) => a + x.length, 0); const o = new Uint8Array(t); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const u16 = (n: number) => [(n >> 8) & 255, n & 255];

/** Racionais (graus/minutos/segundos) distintivos: 24 bytes. */
export const LAT = [2357, 1, 4321, 1, 98765, 1000];
export const LON = [3141, 1, 5926, 1, 53589, 1000];
const racionais = (v: number[], le: boolean) => { const b = new Uint8Array(24); const dv = new DataView(b.buffer); v.forEach((x, i) => dv.setUint32(i * 4, x, le)); return b; };
/** Os 8 primeiros bytes de cada racional de GPS, para procurar restos nos bytes entregues. */
export const RASTROS_GPS = (le = false) => [racionais(LAT, le), racionais(LON, le)];

export interface OpcoesTiff { le?: boolean; gps?: boolean; miniatura?: boolean; orientacao?: number; gpsOffsetRuim?: number; gpsValorRuim?: boolean; laco?: boolean; texto?: boolean }
export const MODELO = "EOS R5 FICT";
export const FABRICANTE = "CanonFict";
export const LENTE = "RF 50mm FICT";
export const DESCRICAO = "Rua Ficticia 123";
export const COMENTARIO_USUARIO = "casa da Rua Ficticia";

/** TIFF com IFD0 (Make, Model, Orientation, ExifIFD, GPS [+ ImageDescription e Artist com texto=true]), IFD do Exif (ExposureTime, DateTimeOriginal,
 *  LensModel [+ UserComment e MakerNote com GPS com texto=true]), IFD do GPS e IFD1 (miniatura JPEG com GPS proprio). */
export function tiff(o: OpcoesTiff = {}): Uint8Array {
  const le = o.le ?? false;
  const gps = o.gps ?? true;
  const mini = o.miniatura ?? false;
  const texto = o.texto ?? false;
  const b = new Uint8Array(4096);
  const dv = new DataView(b.buffer);
  const w16 = (p: number, v: number) => dv.setUint16(p, v, le);
  const w32 = (p: number, v: number) => dv.setUint32(p, v, le);
  b[0] = le ? 0x49 : 0x4d; b[1] = b[0]; w16(2, 42); w32(4, 8);
  const entrada = (p: number, tag: number, tipo: number, cont: number, val: number) => { w16(p, tag); w16(p + 2, tipo); w32(p + 4, cont); if (tipo === 3 && cont === 1) w16(p + 8, val); else w32(p + 8, val); };
  const OFF_MAKE = 110, OFF_MODEL = 126, OFF_EXIF = 150, OFF_DATA = 220, OFF_ET = 240, OFF_LENS = 250, OFF_GPS = 270, OFF_LAT = 330, OFF_LON = 354, OFF_IFD1 = 380, OFF_MINI = 700;
  const OFF_DESC = 500, OFF_UC = 520, OFF_MN = 544, OFF_ART = 600;
  // IFD0 (tags em ordem crescente)
  const ifd0: Array<[number, number, number, number]> = [];
  const make = FABRICANTE + "\0"; const model = MODELO + "\0";
  const desc = DESCRICAO + "\0";
  if (texto) ifd0.push([0x010e, 2, desc.length, OFF_DESC]);
  ifd0.push([0x010f, 2, make.length, OFF_MAKE], [0x0110, 2, model.length, OFF_MODEL], [0x0112, 3, 1, o.orientacao ?? 6]);
  if (texto) ifd0.push([0x013b, 2, 12, OFF_ART]);
  ifd0.push([0x8769, 4, 1, OFF_EXIF]);
  if (gps) ifd0.push([0x8825, 4, 1, o.gpsOffsetRuim ?? OFF_GPS]);
  w16(8, ifd0.length);
  let p = 10;
  for (const e of ifd0) { entrada(p, e[0], e[1], e[2], e[3]); p += 12; }
  w32(p, o.laco ? 8 : mini ? OFF_IFD1 : 0);
  b.set(bytesDe(make), OFF_MAKE); b.set(bytesDe(model), OFF_MODEL);
  b.set(bytesDe(desc), OFF_DESC); b.set(bytesDe("Fulana Ficti\0"), OFF_ART);
  // IFD do Exif
  const lente = LENTE + "\0";
  const ex: Array<[number, number, number, number]> = [[0x829a, 5, 1, OFF_ET], [0x9003, 2, 20, OFF_DATA]];
  if (texto) ex.push([0x9286, 7, 24, OFF_UC], [0x927c, 7, 48, OFF_MN]);
  ex.push([0xa434, 2, lente.length, OFF_LENS]);
  w16(OFF_EXIF, ex.length);
  ex.forEach((e, i) => entrada(OFF_EXIF + 2 + i * 12, e[0], e[1], e[2], e[3]));
  w32(OFF_EXIF + 2 + ex.length * 12, 0);
  b.set(bytesDe("2027:03:10 10:00:00\0"), OFF_DATA);
  dv.setUint32(OFF_ET, 1, le); dv.setUint32(OFF_ET + 4, 125, le);
  b.set(bytesDe(lente), OFF_LENS);
  b.set(bytesDe("ASCII\0\0\0" + COMENTARIO_USUARIO.slice(0, 16)), OFF_UC);
  b.set(juntar(bytesDe("Maker\0"), racionais(LAT, le), bytesDe("Cidade Ficticia").slice(0, 18)), OFF_MN); // MakerNote com coordenadas dentro
  // IFD do GPS
  if (gps) {
    w16(OFF_GPS, 4);
    entrada(OFF_GPS + 2, 1, 2, 2, 0); b.set(bytesDe("S\0"), OFF_GPS + 10);
    entrada(OFF_GPS + 14, 0x0002, 5, 3, o.gpsValorRuim ? 0x7ffffff0 : OFF_LAT);
    entrada(OFF_GPS + 26, 3, 2, 2, 0); b.set(bytesDe("W\0"), OFF_GPS + 34);
    entrada(OFF_GPS + 38, 0x0004, 5, 3, OFF_LON);
    w32(OFF_GPS + 50, 0);
    b.set(racionais(LAT, le), OFF_LAT); b.set(racionais(LON, le), OFF_LON);
  }
  if (mini) {
    const miniJpeg = juntar([0xff, 0xd8], app1Exif(tiff({ le, miniatura: false, gps: true })), [0xff, 0xd9]);
    w16(OFF_IFD1, 2); entrada(OFF_IFD1 + 2, 0x0201, 4, 1, OFF_MINI); entrada(OFF_IFD1 + 14, 0x0202, 4, 1, miniJpeg.length); w32(OFF_IFD1 + 26, 0);
    const t = new Uint8Array(OFF_MINI + miniJpeg.length); t.set(b.subarray(0, OFF_MINI)); t.set(miniJpeg, OFF_MINI); return t;
  }
  return b.slice(0, OFF_MINI);
}

export const app1Exif = (t: Uint8Array) => segmento(0xe1, juntar(bytesDe("Exif\0\0"), t));
export function segmento(marcador: number, carga: Uint8Array): Uint8Array {
  if (carga.length + 2 > 0xffff) throw new Error("segmento grande demais para o teste");
  return juntar([0xff, marcador, ...u16(carga.length + 2)], carga);
}

export const XMP_GPS = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:tiff="http://ns.adobe.com/tiff/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" exif:GPSLatitude="23,33.0S" exif:GPSLongitude='46,38.2W' photoshop:City="Cidade Ficticia" photoshop:Credit="Estudio Ficticio" tiff:Model="${MODELO}"><exif:GPSAltitude>760/1</exif:GPSAltitude><photoshop:Country>Brasil</photoshop:Country><photoshop:State>Estado Ficticio</photoshop:State><Iptc4xmpExt:LocationCreated><rdf:Bag><rdf:li><rdf:Description Iptc4xmpExt:Sublocation="Rua Ficticia 123"/></rdf:li></rdf:Bag></Iptc4xmpExt:LocationCreated></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
export const app1Xmp = (xmp = XMP_GPS) => segmento(0xe1, juntar(bytesDe("http://ns.adobe.com/xap/1.0/\0"), bytesDe(xmp)));

export const ICC = juntar(bytesDe("ICC_PROFILE\0"), [1, 1], new Uint8Array(300).map((_, i) => (i * 7 + 3) & 255));
export const app2Icc = () => segmento(0xe2, ICC);

export function app13Iptc(): Uint8Array {
  const reg = (ds: number, s: string) => { const t = bytesDe(s); return juntar([0x1c, 2, ds, ...u16(t.length)], t); };
  const iptc = juntar(reg(80, "Fotografa Ficticia"), reg(90, "Cidade Ficticia"), reg(101, "Brasil"));
  const par = iptc.length % 2 === 1 ? [0] : [];
  const rec = juntar(bytesDe("8BIM"), [0x04, 0x04, 0, 0], [(iptc.length >>> 24) & 255, (iptc.length >>> 16) & 255, (iptc.length >>> 8) & 255, iptc.length & 255], iptc, par);
  return segmento(0xed, juntar(bytesDe("Photoshop 3.0\0"), rec));
}

/** Dados comprimidos sinteticos: com 0xFF seguido de 0x00 (byte stuffing) e marcadores RST, como num JPEG de verdade. */
export function dadosComprimidos(n: number, semente = 1): Uint8Array {
  const d = new Uint8Array(n);
  for (let i = 0; i < n; i++) d[i] = ((i * 37 + semente * 11) % 253) & 0xfe;
  for (let i = 40; i + 2 < n; i += 97) { d[i] = 0xff; d[i + 1] = 0x00; }
  for (let i = 60; i + 2 < n; i += 1031) { d[i] = 0xff; d[i + 1] = 0xd0 + ((i >> 3) & 7); }
  return d;
}

export const sof0 = (l = 6000, a = 4000) => segmento(0xc0, juntar([8, ...u16(a), ...u16(l), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]));
export const sos = () => segmento(0xda, juntar([3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]));

export interface OpcoesJpegGps { tiff?: OpcoesTiff; exif?: boolean; xmp?: boolean; icc?: boolean; iptc?: boolean; com?: string; depoisDoScan?: Uint8Array[]; bytesScan?: number; extras?: Uint8Array[]; semEoi?: boolean }
export interface JpegGps { bytes: Uint8Array; scan: Uint8Array; sof: Uint8Array; icc: Uint8Array }

export function jpegComGps(o: OpcoesJpegGps = {}): JpegGps {
  const sofB = sof0();
  const scan = dadosComprimidos(o.bytesScan ?? 5000);
  const partes: Uint8Array[] = [Uint8Array.of(0xff, 0xd8), segmento(0xe0, bytesDe("JFIF\0\x01\x01\0\0\x01\0\x01\0\0"))];
  if (o.exif ?? true) partes.push(app1Exif(tiff(o.tiff)));
  if (o.xmp ?? true) partes.push(app1Xmp());
  if (o.icc ?? true) partes.push(app2Icc());
  if (o.iptc ?? true) partes.push(app13Iptc());
  if (o.com !== undefined) partes.push(segmento(0xfe, bytesDe(o.com)));
  partes.push(...(o.extras ?? []), sofB, sos(), scan);
  for (const s of o.depoisDoScan ?? []) partes.push(s);
  if (!o.semEoi) partes.push(Uint8Array.of(0xff, 0xd9));
  return { bytes: juntar(...partes), scan, sof: sofB, icc: segmento(0xe2, ICC) };
}

// ---- leitura independente (para provar o que SAIU) ----
export interface Seg { marcador: number; ini: number; tam: number }
/** Lista os segmentos ate o primeiro SOS (inclusive) e devolve onde comecam os dados comprimidos. */
export function segmentos(b: Uint8Array): { lista: Seg[]; inicioDados: number } {
  const lista: Seg[] = [];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw new Error("estrutura quebrada na saida em " + i);
    const m = b[i + 1];
    const tam = (b[i + 2] << 8) | b[i + 3];
    lista.push({ marcador: m, ini: i, tam: tam + 2 });
    i += 2 + tam;
    if (m === 0xda) return { lista, inicioDados: i };
  }
  throw new Error("sem SOS");
}
export const indiceDe = (b: Uint8Array, alvo: Uint8Array | string): number => {
  const a = typeof alvo === "string" ? bytesDe(alvo) : alvo;
  outer: for (let i = 0; i + a.length <= b.length; i++) { for (let j = 0; j < a.length; j++) if (b[i + j] !== a[j]) continue outer; return i; }
  return -1;
};
export const contem = (b: Uint8Array, alvo: Uint8Array | string) => indiceDe(b, alvo) >= 0;

/** Lista as tags do IFD0 do primeiro Exif da saida (sem depender do codigo testado). */
export function tagsIfd0(b: Uint8Array): Map<number, number> {
  const { lista } = segmentos(b);
  const s = lista.find((x) => x.marcador === 0xe1 && String.fromCharCode(...b.subarray(x.ini + 4, x.ini + 8)) === "Exif");
  const r = new Map<number, number>();
  if (!s) return r;
  const t = b.subarray(s.ini + 10, s.ini + s.tam);
  const le = t[0] === 0x49;
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const off = dv.getUint32(4, le);
  const n = dv.getUint16(off, le);
  for (let i = 0; i < n; i++) { const e = off + 2 + i * 12; r.set(dv.getUint16(e, le), dv.getUint16(e + 2, le) === 3 ? dv.getUint16(e + 8, le) : dv.getUint32(e + 8, le)); }
  return r;
}

export function fluxoEmPartes(b: Uint8Array, tam: number): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({ pull(c) { if (i >= b.length) { c.close(); return; } c.enqueue(b.slice(i, i + tam)); i += tam; } });
}
export async function lerTudo(f: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const r = f.getReader(); const partes: Uint8Array[] = [];
  for (;;) { const { done, value } = await r.read(); if (done) break; partes.push(value); }
  return juntar(...partes);
}

// ---- Photoshop (APP13) ----
export function recursoPs(id: number, dados: Uint8Array): Uint8Array {
  const pad = dados.length % 2 ? [0] : [];
  return juntar(bytesDe("8BIM"), [id >> 8, id & 255, 0, 0], [(dados.length >>> 24) & 255, (dados.length >>> 16) & 255, (dados.length >>> 8) & 255, dados.length & 255], dados, pad);
}
export const app13De = (...rs: Uint8Array[]) => segmento(0xed, juntar(bytesDe("Photoshop 3.0\0"), ...rs));
/** Dados IPTC (registro 2) com autor (fica) e cidade/pais (saem). */
export function iptcDados(): Uint8Array {
  const reg = (ds: number, s: string) => { const t = bytesDe(s); return juntar([0x1c, 2, ds, ...u16(t.length)], t); };
  return juntar(reg(80, "Fotografa Ficticia"), reg(90, "Cidade Ficticia"), reg(101, "Brasil"), reg(120, "Legenda Rua Ficticia 9"));
}
