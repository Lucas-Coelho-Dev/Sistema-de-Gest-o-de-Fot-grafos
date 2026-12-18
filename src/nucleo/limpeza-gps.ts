// G17-08 (DEC-0027, TSK-0078): remove a LOCALIZACAO da foto em ALTA na hora de servir, sem recomprimir.
// Somente APIs Web (nucleo sem node:). Parser proprio e pequeno de JPEG, em FLUXO, de custo LINEAR no tamanho do arquivo.
//
// LISTA BRANCA (o que sai e o que NAO sai e dito no relatorio relatorios/galeria-g17-08.md):
//   MANTIDOS:  APP0 JFIF (e JFXX sem miniatura JPEG), APP1 Exif RECONSTRUIDO so com tags permitidas, APP1 XMP com os campos de local e de
//              texto livre apagados, APP2 ICC_PROFILE, APP13 com SOMENTE o recurso 8BIM 0x0404 (IPTC) ja limpo, APP14 Adobe, e os segmentos de
//              imagem (DQT, DHT, DAC, SOFn, DRI, DNL, SOS, RSTn, EOI) com os bytes comprimidos IDENTICOS (nunca recomprime).
//   DESCARTADOS: COM, todo outro APPn (APP3 Meta, MPF, MakerNote proprietario, Ducky...), XMP estendido, APP1 desconhecido, miniatura do
//              Exif, e qualquer byte depois do ultimo EOI.
// Exif: o TIFF e REMONTADO do zero a partir das tags permitidas (nada "esquecido" no arquivo: sem GPS IFD, sem MakerNote, sem UserComment,
// sem ImageDescription, sem Artist/Copyright, sem miniatura, sem bytes soltos). Estrutura invalida: o segmento e descartado.
// Falha fechada: se a estrutura do arquivo nao permitir seguir, lanca ErroLimpezaGps e nada e entregue.

export class ErroLimpezaGps extends Error {
  constructor(motivo: string) { super(motivo); this.name = "ErroLimpezaGps"; }
}

/** Teto de bytes de SAIDA acumulados antes do primeiro SOS (cabecalho). */
export const LIMITE_CABECALHO = 4 * 1024 * 1024;
/** Teto de bytes de ENTRADA lidos antes do primeiro SOS (preenchimento 0xFF, segmentos descartados...). */
export const LIMITE_LEITURA_CABECALHO = 8 * 1024 * 1024;
/** Teto de segmentos de marcador por arquivo (um JPEG normal tem dezenas). */
export const LIMITE_SEGMENTOS = 4096;
const MAX_IMAGENS = 8;
const MAX_VALOR_EXIF = 256;
const MAX_ASCII_EXIF = 64;
const TAMANHO_TIPO: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

const texto = (b: Uint8Array, ini: number, n: number) => { let s = ""; for (let i = ini; i < ini + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const comecaCom = (b: Uint8Array, prefixo: string) => b.length >= prefixo.length && texto(b, 0, prefixo.length) === prefixo;

// ---------------------------------------------------------------------------------------------
// Exif: reconstrucao com lista branca de tags
// ---------------------------------------------------------------------------------------------
/** IFD0: camera, orientacao, resolucao, data. (Sem ImageDescription, Artist, Copyright, Software, GPS, miniatura.) */
const TAGS_IFD0 = new Set([0x010f, 0x0110, 0x0112, 0x011a, 0x011b, 0x0128, 0x0132, 0x0213]);
/** IFD do Exif: exposicao, lente, datas, parametros de captura. (Sem MakerNote, UserComment, numeros de serie, dono, Interop.) */
const TAGS_EXIF = new Set([
  0x829a, 0x829d, 0x8822, 0x8827, 0x8830, 0x8833, 0x9000, 0x9003, 0x9004, 0x9101, 0x9201, 0x9202, 0x9203, 0x9204, 0x9205, 0x9206, 0x9207, 0x9208,
  0x9209, 0x920a, 0x9290, 0x9291, 0x9292, 0xa000, 0xa001, 0xa002, 0xa003, 0xa20e, 0xa20f, 0xa210, 0xa217, 0xa300, 0xa301, 0xa401, 0xa402, 0xa403,
  0xa404, 0xa405, 0xa406, 0xa407, 0xa408, 0xa409, 0xa40a, 0xa40c, 0xa432, 0xa433, 0xa434,
]);
interface EntradaExif { tag: number; tipo: number; cont: number; dados: Uint8Array }

/** Le um IFD e devolve so as entradas permitidas e validas. null = o IFD em si e invalido (fora do arquivo, contagem absurda). */
function lerIfd(t: Uint8Array, dv: DataView, le: boolean, off: number, permitidas: Set<number>): EntradaExif[] | null {
  if (off < 8 || off + 2 > t.length) return null;
  const n = dv.getUint16(off, le);
  if (n > 512 || off + 2 + n * 12 + 4 > t.length) return null;
  const r: EntradaExif[] = [];
  for (let i = 0; i < n; i++) {
    const e = off + 2 + i * 12;
    const tag = dv.getUint16(e, le);
    if (!permitidas.has(tag)) continue;
    const tipo = dv.getUint16(e + 2, le);
    const cont = dv.getUint32(e + 4, le);
    const tam = TAMANHO_TIPO[tipo];
    if (!tam || cont === 0 || cont > MAX_VALOR_EXIF) continue;
    const total = tam * cont;
    if (total > MAX_VALOR_EXIF) continue;
    let dados: Uint8Array;
    if (total <= 4) dados = t.slice(e + 8, e + 8 + total);
    else {
      const o = dv.getUint32(e + 8, le);
      if (o < 8 || o + total > t.length) continue; // valor fora do arquivo: a entrada some
      dados = t.slice(o, o + total);
    }
    if (tipo === 2) { // texto: so ASCII imprimivel e curto (Make, Model, datas, lente); nada de texto livre longo
      if (total > MAX_ASCII_EXIF) continue;
      let ok = true;
      for (let k = 0; k < dados.length; k++) { const c = dados[k]; if (!(c === 0 || (c >= 0x20 && c < 0x7f))) { ok = false; break; } }
      if (!ok) continue;
    }
    r.push({ tag, tipo, cont, dados });
  }
  r.sort((a, b) => a.tag - b.tag);
  return r;
}

/** Remonta o TIFF so com as tags permitidas. null = nada aproveitavel ou estrutura invalida (o segmento e descartado). */
function reconstruirExif(t: Uint8Array): Uint8Array | null {
  if (t.length < 8) return null;
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return null;
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  if (dv.getUint16(2, le) !== 42) return null;
  const off0 = dv.getUint32(4, le);
  const ifd0 = lerIfd(t, dv, le, off0, new Set([...TAGS_IFD0, 0x8769]));
  if (!ifd0) return null;
  let sub: EntradaExif[] = [];
  const ptr = ifd0.find((e) => e.tag === 0x8769);
  if (ptr && ptr.tipo === 4 && ptr.cont === 1) {
    const offE = new DataView(ptr.dados.buffer, ptr.dados.byteOffset, 4).getUint32(0, le);
    if (offE !== off0) sub = lerIfd(t, dv, le, offE, TAGS_EXIF) ?? [];
  }
  const principais = ifd0.filter((e) => e.tag !== 0x8769);
  const n0 = principais.length + (sub.length > 0 ? 1 : 0);
  if (n0 === 0) return null;
  const tamIfd0 = 2 + n0 * 12 + 4;
  const tamIfdE = sub.length > 0 ? 2 + sub.length * 12 + 4 : 0;
  const offE = 8 + tamIfd0;
  let blob = 8 + tamIfd0 + tamIfdE;
  const fora: Array<[number, Uint8Array]> = [];
  const reservar = (d: Uint8Array) => { const o = blob; fora.push([o, d]); blob += d.length + (d.length % 2); return o; };
  const saida = new Uint8Array(8 + tamIfd0 + tamIfdE + [...principais, ...sub].reduce((a, e) => a + (e.dados.length > 4 ? e.dados.length + (e.dados.length % 2) : 0), 0));
  const w = new DataView(saida.buffer);
  saida[0] = t[0]; saida[1] = t[1]; w.setUint16(2, 42, le); w.setUint32(4, 8, le);
  const escrever = (ifdOff: number, lista: EntradaExif[], extra?: { tag: number; valor: number }) => {
    const todas: Array<EntradaExif | { tag: number; valor: number }> = extra ? [...lista, extra].sort((a, b) => a.tag - b.tag) : lista;
    w.setUint16(ifdOff, todas.length, le);
    todas.forEach((e, i) => {
      const p = ifdOff + 2 + i * 12;
      w.setUint16(p, e.tag, le);
      if ("valor" in e) { w.setUint16(p + 2, 4, le); w.setUint32(p + 4, 1, le); w.setUint32(p + 8, e.valor, le); return; }
      w.setUint16(p + 2, e.tipo, le); w.setUint32(p + 4, e.cont, le);
      if (e.dados.length <= 4) saida.set(e.dados, p + 8); else w.setUint32(p + 8, reservar(e.dados), le);
    });
    w.setUint32(ifdOff + 2 + todas.length * 12, 0, le);
  };
  escrever(8, principais, sub.length > 0 ? { tag: 0x8769, valor: offE } : undefined);
  if (sub.length > 0) escrever(offE, sub);
  for (const [o, d] of fora) saida.set(d, o);
  return saida;
}

// ---------------------------------------------------------------------------------------------
// XMP (texto): campos de local e de texto livre viram espacos do mesmo tamanho
// ---------------------------------------------------------------------------------------------
const ALVOS_XMP: Array<{ ns: string; nomes: string[] }> = [
  { ns: "http://ns.adobe.com/exif/1.0/", nomes: ["GPS[A-Za-z0-9]*", "UserComment", "MakerNote"] },
  { ns: "http://ns.adobe.com/photoshop/1.0/", nomes: ["City", "State", "Country", "Headline", "Instructions", "CaptionWriter"] },
  { ns: "http://ns.adobe.com/tiff/1.0/", nomes: ["ImageDescription"] },
  { ns: "http://purl.org/dc/elements/1.1/", nomes: ["description"] },
  { ns: "http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/", nomes: ["Location", "CountryCode"] },
  { ns: "http://iptc.org/std/Iptc4xmpExt/2008-02-29/", nomes: ["LocationCreated", "LocationShown", "CountryName", "ProvinceState", "City", "Sublocation", "WorldRegion"] },
];
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Limpa o XMP no proprio lugar. false = nao foi possivel garantir (descartar o segmento). */
function limparXmp(carga: Uint8Array): boolean {
  if (carga.length >= 2 && ((carga[0] === 0xfe && carga[1] === 0xff) || (carga[0] === 0xff && carga[1] === 0xfe))) return false; // UTF-16
  let fimUtil = carga.length;
  while (fimUtil > 0 && carga[fimUtil - 1] === 0) fimUtil--; // alguns programas terminam o pacote com NUL
  let s = "";
  for (let i = 0; i < carga.length; i++) { if (carga[i] === 0 && i < fimUtil) return false; s += String.fromCharCode(carga[i]); }
  if (/xmlns\s*=\s*["']http:\/\/ns\.adobe\.com\/exif\//i.test(s)) return false; // exif como namespace padrao: nomes sem prefixo
  const prefixos = new Map<string, Set<string>>();
  for (const m of s.matchAll(/xmlns:([A-Za-z_][\w.-]*)\s*=\s*(["'])(.*?)\2/g)) {
    if (!prefixos.has(m[3])) prefixos.set(m[3], new Set());
    prefixos.get(m[3])!.add(m[1]);
  }
  const intervalos: Array<[number, number]> = [];
  const apagar = (re: RegExp) => { for (const m of s.matchAll(re)) intervalos.push([m.index!, m.index! + m[0].length]); };
  const padroes = (P: string, N: string) => { // P e N ja sao pedacos de expressao regular
    apagar(new RegExp(`${P}:${N}\\s*=\\s*"[^"]*"`, "g"));
    apagar(new RegExp(`${P}:${N}\\s*=\\s*'[^']*'`, "g"));
    apagar(new RegExp(`<${P}:${N}(?=[\\s/>])[^>]*?/>`, "g"));
    apagar(new RegExp(`<${P}:${N}(?=[\\s/>])[^>]*?>[\\s\\S]*?</${P}:${N}\\s*>`, "g"));
  };
  for (const alvo of ALVOS_XMP) for (const p of prefixos.get(alvo.ns) ?? []) for (const n of alvo.nomes) padroes(escapar(p), n);
  padroes("[\\w.-]+", "GPS[A-Za-z0-9]*"); // sem depender do prefixo declarado
  for (const [a, b] of intervalos) carga.fill(0x20, a, b);
  let restante = "";
  for (let i = 0; i < carga.length; i++) restante += String.fromCharCode(carga[i]);
  return !/[\w.-]:GPS[A-Za-z]/i.test(restante) && !/GPS(Latitude|Longitude|Altitude|Version|Map|Area|Dest|Img|Track|Speed|Status|Measure|DOP|Satellites|Processing|DateStamp|TimeStamp)/i.test(restante);
}

// ---------------------------------------------------------------------------------------------
// APP13 (Photoshop): so o recurso 8BIM 0x0404 (IPTC), com local e legenda zerados; os demais recursos (0x0422, 0x0423, 0x0424...) saem
// ---------------------------------------------------------------------------------------------
/** 2:40 instrucoes, 2:90 cidade, 2:92 sublocal, 2:95 estado, 2:100 codigo do pais, 2:101 pais, 2:120 legenda. */
const IPTC_ZERAR = new Set([40, 90, 92, 95, 100, 101, 120]);
function reconstruirApp13(carga: Uint8Array): Uint8Array | null {
  if (!comecaCom(carga, "Photoshop 3.0\0")) return null;
  let i = 14;
  let iptc: Uint8Array | null = null;
  while (i < carga.length) {
    if (i + 12 > carga.length || texto(carga, i, 4) !== "8BIM") return null;
    const id = (carga[i + 4] << 8) | carga[i + 5];
    const nomeTam = carga[i + 6];
    let p = i + 7 + nomeTam;
    if ((1 + nomeTam) % 2 === 1) p += 1;
    if (p + 4 > carga.length) return null;
    const tam = ((carga[p] << 24) | (carga[p + 1] << 16) | (carga[p + 2] << 8) | carga[p + 3]) >>> 0;
    const dados = p + 4;
    if (dados + tam > carga.length) return null;
    if (id === 0x0404 && !iptc) iptc = carga.slice(dados, dados + tam);
    i = dados + tam + (tam % 2);
  }
  if (!iptc) return null;
  let k = 0;
  while (k < iptc.length) {
    if (k + 5 > iptc.length || iptc[k] !== 0x1c) return null;
    const reg = iptc[k + 1], ds = iptc[k + 2];
    const len = (iptc[k + 3] << 8) | iptc[k + 4];
    if (len & 0x8000 || k + 5 + len > iptc.length) return null; // tamanho estendido ou fora do recurso: descartar
    if (reg === 2 && IPTC_ZERAR.has(ds)) iptc.fill(0, k + 5, k + 5 + len);
    k += 5 + len;
  }
  const saida = new Uint8Array(14 + 12 + iptc.length + (iptc.length % 2));
  saida.set(carga.subarray(0, 14), 0);
  saida.set([0x38, 0x42, 0x49, 0x4d, 0x04, 0x04, 0, 0, (iptc.length >>> 24) & 255, (iptc.length >>> 16) & 255, (iptc.length >>> 8) & 255, iptc.length & 255], 14);
  saida.set(iptc, 26);
  return saida;
}

// ---------------------------------------------------------------------------------------------
// Decisao por segmento (lista branca)
// ---------------------------------------------------------------------------------------------
/** Segmentos de imagem repassados como estao: DQT, DHT, DAC, DRI, DNL e SOF0-3/5-7/9-11/13-15. SOS e tratado a parte. */
const SEGMENTOS_IMAGEM = new Set([0xdb, 0xc4, 0xcc, 0xdd, 0xdc, 0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf, 0xda]);

/** undefined = repassa o segmento original sem copiar; null = descarta; Uint8Array = nova carga. */
function decidir(marcador: number, carga: Uint8Array): Uint8Array | null | undefined {
  if (SEGMENTOS_IMAGEM.has(marcador)) return undefined;
  if (marcador === 0xe0) { // APP0
    if (comecaCom(carga, "JFIF\0")) return undefined;
    if (comecaCom(carga, "JFXX\0") && carga.length > 5 && carga[5] !== 0x10) return undefined; // 0x10 = miniatura JPEG (pode ter Exif proprio)
    return null;
  }
  if (marcador === 0xe1) { // APP1
    if (comecaCom(carga, "Exif\0")) { const t = reconstruirExif(carga.slice(6)); return t ? juntar2(carga.subarray(0, 6), t) : null; }
    if (comecaCom(carga, "http://ns.adobe.com/xap/1.0/\0")) { const c = carga.slice(); return limparXmp(c.subarray(29)) ? c : null; }
    return null; // XMP estendido e qualquer APP1 desconhecido
  }
  if (marcador === 0xe2) return comecaCom(carga, "ICC_PROFILE\0") ? undefined : null; // MPF e demais APP2 saem
  if (marcador === 0xed) return reconstruirApp13(carga);
  if (marcador === 0xee) return comecaCom(carga, "Adobe") ? undefined : null;
  return null; // COM e todo outro marcador
}
function juntar2(a: Uint8Array, b: Uint8Array): Uint8Array { const r = new Uint8Array(a.length + b.length); r.set(a); r.set(b, a.length); return r; }

// ---------------------------------------------------------------------------------------------
// Maquina de estados em fluxo (linear: cada byte e examinado um numero constante de vezes)
// ---------------------------------------------------------------------------------------------
type Estado = "inicio" | "marcador" | "dados" | "apos_eoi" | "descarte";

export class LimpadorJpeg {
  private estado: Estado = "inicio";
  private pbuf = new Uint8Array(0); // sobra de um pedaco anterior (no maximo um segmento de 64 KB mais um cabecalho)
  private plen = 0;
  /** true depois do primeiro SOS: a partir daqui o cabecalho principal ja foi entregue. */
  cabecalhoPronto = false;
  private imagens = 0;
  private segmentos = 0;
  private viuSos = false; // a imagem atual ja teve um SOS (sem scan nao ha imagem)

  private anexar(parte: Uint8Array) {
    const preciso = this.plen + parte.length;
    if (preciso > this.pbuf.length) { const n = new Uint8Array(Math.max(preciso, this.pbuf.length * 2, 1024)); n.set(this.pbuf.subarray(0, this.plen)); this.pbuf = n; }
    this.pbuf.set(parte, this.plen);
    this.plen = preciso;
  }

  /** Recebe um pedaco; devolve os pedacos limpos que ja podem sair. */
  empurrar(parte: Uint8Array): Uint8Array[] {
    if (this.estado === "descarte") return [];
    const saida: Uint8Array[] = [];
    let b: Uint8Array;
    let dono = true; // true: b e o proprio pedaco recebido (pode sair por referencia); false: b vive no buffer interno (sai por copia)
    if (this.plen === 0) b = parte;
    else { this.anexar(parte); b = this.pbuf.subarray(0, this.plen); dono = false; }
    const emitir = (x: Uint8Array) => { saida.push(dono ? x : x.slice()); };
    let i = 0;
    laco: while (i < b.length) {
      switch (this.estado) {
        case "inicio": {
          if (b.length - i < 3) break laco;
          if (b[i] !== 0xff || b[i + 1] !== 0xd8 || b[i + 2] !== 0xff) throw new ErroLimpezaGps("assinatura");
          emitir(b.subarray(i, i + 2)); i += 2; this.estado = "marcador"; this.imagens++; this.viuSos = false;
          break;
        }
        case "dados": {
          // bytes comprimidos: passam INTACTOS ate o proximo marcador de verdade (FF seguido de algo diferente de 00, RSTn e FF)
          let j = i, achou = -1;
          while (j < b.length) {
            const f = b.indexOf(0xff, j);
            if (f === -1) { j = b.length; break; }
            if (f + 1 >= b.length) { j = f; break; } // FF na borda: espera o proximo pedaco
            const n = b[f + 1];
            if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) { j = f + 2; continue; }
            if (n === 0xff) { j = f + 1; continue; }
            achou = f; break;
          }
          if (achou === -1) { if (j > i) emitir(b.subarray(i, j)); i = j; break laco; }
          if (achou > i) emitir(b.subarray(i, achou));
          i = achou; this.estado = "marcador";
          break;
        }
        case "marcador": {
          if (b[i] !== 0xff) throw new ErroLimpezaGps("estrutura");
          let k = i;
          while (k < b.length && b[k] === 0xff) k++; // preenchimento 0xFF consumido em bloco (nunca vira um pedaco por byte)
          if (k >= b.length) { i = b.length - 1; break laco; } // so preenchimento ate agora: guarda 1 FF
          const m = b[k], ini = k - 1;
          if (m === 0x00 || m === 0xd8) throw new ErroLimpezaGps("estrutura");
          if (m === 0xd9) { if (!this.viuSos) throw new ErroLimpezaGps("sem_scan"); emitir(b.subarray(ini, k + 1)); i = k + 1; this.estado = "apos_eoi"; break; }
          if (++this.segmentos > LIMITE_SEGMENTOS) throw new ErroLimpezaGps("segmentos_demais");
          if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i = k + 1; break; } // marcadores sem corpo fora de scan: descartados
          if (b.length - k < 3) { i = ini; this.segmentos--; break laco; }
          const tam = (b[k + 1] << 8) | b[k + 2];
          if (tam < 2) throw new ErroLimpezaGps("estrutura");
          if (b.length - ini < 2 + tam) { i = ini; this.segmentos--; break laco; } // segmento incompleto (no maximo 64 KB guardados)
          const fim = ini + 2 + tam;
          if (m === 0xda) {
            this.viuSos = true;
            if (this.estado === "marcador") { this.cabecalhoPronto = true; this.estado = "dados"; }
            emitir(b.subarray(ini, fim));
          } else if (SEGMENTOS_IMAGEM.has(m)) emitir(b.subarray(ini, fim));
          else {
            const r = decidir(m, b.subarray(k + 3, fim));
            if (r !== null && r !== undefined) {
              if (r.length + 2 > 0xffff) throw new ErroLimpezaGps("segmento_grande");
              const seg = new Uint8Array(4 + r.length);
              seg[0] = 0xff; seg[1] = m; seg[2] = ((r.length + 2) >> 8) & 255; seg[3] = (r.length + 2) & 255; seg.set(r, 4);
              saida.push(seg);
            } else if (r === undefined) emitir(b.subarray(ini, fim));
          }
          i = fim;
          break;
        }
        case "apos_eoi": { // outra imagem do arquivo (ex.: MPO) segue sendo limpa; qualquer outra coisa (e o excesso de imagens) e DESCARTADA
          if (b.length - i < 3) break laco;
          if (b[i] === 0xff && b[i + 1] === 0xd8 && b[i + 2] === 0xff && this.imagens < MAX_IMAGENS) { this.estado = "inicio"; break; }
          this.estado = "descarte"; this.plen = 0; return saida;
        }
        default: this.plen = 0; return saida;
      }
    }
    // guarda so o que ainda nao da para decidir
    if (i < b.length) {
      if (dono) { this.anexarDireto(b.subarray(i)); }
      else { this.pbuf.copyWithin(0, i, this.plen); this.plen -= i; }
    } else this.plen = 0;
    return saida;
  }

  private anexarDireto(resto: Uint8Array) {
    this.plen = 0; this.anexar(resto);
  }

  /** Fim do fluxo: um arquivo que nao terminou num EOI e truncado e NAO e entregue. */
  concluir(): void {
    if ((this.estado !== "apos_eoi" && this.estado !== "descarte") || this.imagens === 0) throw new ErroLimpezaGps("truncado");
  }
}

/** Fila simples com indice (sem Array.shift, que e O(n) por retirada). */
class Fila {
  private itens: Uint8Array[] = [];
  private cabeca = 0;
  get vazia() { return this.cabeca >= this.itens.length; }
  empurrar(xs: Uint8Array[]) { for (const x of xs) this.itens.push(x); }
  tirar(): Uint8Array | undefined {
    if (this.vazia) return undefined;
    const x = this.itens[this.cabeca++];
    if (this.cabeca === this.itens.length) { this.itens = []; this.cabeca = 0; }
    return x;
  }
}

/**
 * Devolve um fluxo com a foto limpa. O cabecalho (ate o primeiro SOS) e processado ANTES de devolver: se o arquivo for recusado, a funcao lanca
 * ErroLimpezaGps e nenhum byte foi entregue. Depois disso o resto e processado em fluxo (memoria constante). Erro apos o cabecalho interrompe o
 * fluxo com erro (use limparJpegCompleto quando o chamador precisa decidir o status HTTP antes de responder).
 */
export async function limparFluxoJpeg(origem: ReadableStream<Uint8Array>): Promise<ReadableStream<Uint8Array>> {
  const leitor = origem.getReader();
  const limpador = new LimpadorJpeg();
  const fila = new Fila();
  let acumulado = 0, lidos = 0, fim = false;
  const cancelar = async () => { await leitor.cancel().catch(() => {}); };
  try {
    while (!limpador.cabecalhoPronto && !fim) {
      const { done, value } = await leitor.read();
      if (done) { limpador.concluir(); fim = true; break; }
      lidos += value.length;
      if (lidos > LIMITE_LEITURA_CABECALHO) throw new ErroLimpezaGps("cabecalho_grande");
      const saida = limpador.empurrar(value);
      for (const p of saida) acumulado += p.length;
      fila.empurrar(saida);
      if (acumulado > LIMITE_CABECALHO) throw new ErroLimpezaGps("cabecalho_grande");
    }
  } catch (e) {
    await cancelar();
    throw e instanceof ErroLimpezaGps ? e : new ErroLimpezaGps("leitura");
  }
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      try {
        while (fila.vazia && !fim) {
          const { done, value } = await leitor.read();
          if (done) { limpador.concluir(); fim = true; break; }
          fila.empurrar(limpador.empurrar(value));
        }
        const p = fila.tirar();
        if (p) c.enqueue(p); else c.close();
      } catch (e) {
        await cancelar();
        c.error(e instanceof ErroLimpezaGps ? e : new ErroLimpezaGps("leitura"));
      }
    },
    cancel: cancelar,
  });
}

/**
 * Limpa a foto INTEIRA antes de devolver (a saida nunca e maior que a entrada: o teto `maxBytes` e o tamanho do arquivo). Qualquer falha, em
 * qualquer ponto do arquivo, lanca ErroLimpezaGps e nada e devolvido: assim a rota responde 404 em vez de uma foto incompleta.
 */
export async function limparJpegCompleto(origem: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const leitor = origem.getReader();
  const limpador = new LimpadorJpeg();
  const partes: Uint8Array[] = [];
  let total = 0, lidos = 0;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      lidos += value.length;
      if (!limpador.cabecalhoPronto && lidos > LIMITE_LEITURA_CABECALHO) throw new ErroLimpezaGps("cabecalho_grande");
      for (const p of limpador.empurrar(value)) { total += p.length; if (total > maxBytes) throw new ErroLimpezaGps("saida_maior_que_entrada"); partes.push(p); }
    }
    limpador.concluir();
  } catch (e) {
    await leitor.cancel().catch(() => {});
    throw e instanceof ErroLimpezaGps ? e : new ErroLimpezaGps("leitura");
  }
  const saida = new Uint8Array(total);
  let o = 0;
  for (const p of partes) { saida.set(p, o); o += p.length; }
  return saida;
}
