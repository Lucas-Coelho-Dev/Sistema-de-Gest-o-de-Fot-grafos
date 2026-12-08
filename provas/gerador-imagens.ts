// Gerador de imagens sinteticas (F1-E1-03). Sem dependencias: codificador JPEG baseline proprio.
// Gera JPEGs ficticios 6000x4000 (gradiente + ruido, sem pessoas) de ~22-28 MB.
// Uso: node provas/gerador-imagens.ts [--quantidade 40] [--saida .dados/imagens-sinteticas]
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

// GEN_LARGURA/GEN_ALTURA existem so para calibracao rapida; o padrao e 6000 x 4000.
const LARGURA = Number(process.env.GEN_LARGURA ?? 6000);
const ALTURA = Number(process.env.GEN_ALTURA ?? 4000);
const PASSO = 24; // quantizacao fixa; o ruido e ajustado para atingir o tamanho
const ALVO_MIN = 22_000_000; // bytes: dentro de 20-30 MB tanto em MB decimal quanto MiB
const ALVO_MAX = 28_000_000;

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21,
  28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54,
  47, 55, 62, 63,
];

// Tabela de cossenos para DCT separavel 8x8.
const COS = new Float64Array(64);
for (let u = 0; u < 8; u++) {
  for (let x = 0; x < 8; x++) {
    COS[u * 8 + x] = (u === 0 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
  }
}

// Huffman simples e valido: AC com 162 simbolos de 8 bits; DC com 12 simbolos de 4 bits.
const AC_SIMBOLOS: number[] = [0x00];
for (let r = 0; r < 16; r++) for (let s = 1; s <= 10; s++) AC_SIMBOLOS.push((r << 4) | s);
AC_SIMBOLOS.push(0xf0);
const AC_CODIGO = new Int32Array(256).fill(-1);
AC_SIMBOLOS.forEach((s, i) => (AC_CODIGO[s] = i));

function crescer(buf: Buffer, usado: number, extra: number): Buffer {
  if (usado + extra <= buf.length) return buf;
  const novo = Buffer.allocUnsafe(buf.length * 2);
  buf.copy(novo, 0, 0, usado);
  return novo;
}

function xorshift(semente: number) {
  let s = semente >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
}

/** Codifica uma imagem sintetica. ruido: amplitude (0-127); passo: quantizacao (1 = qualidade maxima). */
export function codificarJpeg(semente: number, ruido: number, passo: number): Buffer {
  const rnd = xorshift(semente * 2654435761);
  const fase = [(rnd() % 1000) / 1000, (rnd() % 1000) / 1000, (rnd() % 1000) / 1000];
  const base = [60 + (rnd() % 100), 100 + (rnd() % 56), 100 + (rnd() % 56)];

  let out = Buffer.allocUnsafe(32 * 1024 * 1024);
  let n = 0;
  const w16 = (v: number) => {
    out[n++] = v >> 8;
    out[n++] = v & 255;
  };
  // Cabecalhos
  out[n++] = 0xff; out[n++] = 0xd8; // SOI
  out[n++] = 0xff; out[n++] = 0xe0; w16(16);
  for (const b of [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]) out[n++] = b;
  w16(1); w16(1); out[n++] = 0; out[n++] = 0; // JFIF
  out[n++] = 0xff; out[n++] = 0xdb; w16(67); out[n++] = 0; // DQT
  for (let i = 0; i < 64; i++) out[n++] = passo;
  out[n++] = 0xff; out[n++] = 0xc0; w16(17); out[n++] = 8; w16(ALTURA); w16(LARGURA); out[n++] = 3;
  for (let c = 1; c <= 3; c++) { out[n++] = c; out[n++] = 0x11; out[n++] = 0; }
  // DHT DC (4 bits, 12 simbolos)
  out[n++] = 0xff; out[n++] = 0xc4; w16(2 + 1 + 16 + 12); out[n++] = 0x00;
  for (let l = 1; l <= 16; l++) out[n++] = l === 4 ? 12 : 0;
  for (let i = 0; i < 12; i++) out[n++] = i;
  // DHT AC (8 bits, 162 simbolos)
  out[n++] = 0xff; out[n++] = 0xc4; w16(2 + 1 + 16 + 162); out[n++] = 0x10;
  for (let l = 1; l <= 16; l++) out[n++] = l === 8 ? 162 : 0;
  for (const s of AC_SIMBOLOS) out[n++] = s;
  out[n++] = 0xff; out[n++] = 0xda; w16(12); out[n++] = 3;
  for (let c = 1; c <= 3; c++) { out[n++] = c; out[n++] = 0x00; }
  out[n++] = 0; out[n++] = 63; out[n++] = 0;

  // Escritor de bits
  let acc = 0;
  let nb = 0;
  const bits = (valor: number, qtd: number) => {
    acc = (acc << qtd) | (valor & ((1 << qtd) - 1));
    nb += qtd;
    while (nb >= 8) {
      const b = (acc >>> (nb - 8)) & 255;
      out[n++] = b;
      if (b === 0xff) out[n++] = 0;
      nb -= 8;
    }
    acc &= (1 << nb) - 1;
  };
  const categoria = (v: number) => (v === 0 ? 0 : 32 - Math.clz32(Math.abs(v)));

  const amostras = new Float64Array(64);
  const tmp = new Float64Array(64);
  const quant = new Int32Array(64);
  const dcAnterior = [0, 0, 0];
  const bw = LARGURA / 8;
  const bh = ALTURA / 8;

  for (let by = 0; by < bh; by++) {
    out = crescer(out, n, 1 << 20);
    for (let bx = 0; bx < bw; bx++) {
      for (let c = 0; c < 3; c++) {
        // Amostras: gradiente diagonal + ondas suaves + ruido
        for (let j = 0; j < 8; j++) {
          const y = by * 8 + j;
          for (let i = 0; i < 8; i++) {
            const x = bx * 8 + i;
            const g = (x / LARGURA + y / ALTURA) * 0.5;
            const onda = Math.sin((x / 400 + fase[c] * 6.28) + Math.cos(y / 300 + fase[(c + 1) % 3] * 6.28));
            let v = base[c] + 90 * g * (c === 0 ? 1 : c === 1 ? -1 : 0.5) + 35 * onda;
            v += ((rnd() & 1023) / 511.5 - 1) * ruido;
            amostras[j * 8 + i] = (v < 0 ? 0 : v > 255 ? 255 : v) - 128;
          }
        }
        // DCT separavel: linhas e depois colunas
        for (let j = 0; j < 8; j++)
          for (let u = 0; u < 8; u++) {
            let s = 0;
            for (let i = 0; i < 8; i++) s += amostras[j * 8 + i] * COS[u * 8 + i];
            tmp[j * 8 + u] = s;
          }
        for (let u = 0; u < 8; u++)
          for (let v = 0; v < 8; v++) {
            let s = 0;
            for (let j = 0; j < 8; j++) s += tmp[j * 8 + u] * COS[v * 8 + j];
            quant[v * 8 + u] = Math.round(s / passo);
          }
        // DC
        const dc = quant[0];
        const dif = dc - dcAnterior[c];
        dcAnterior[c] = dc;
        const sd = categoria(dif);
        bits(sd, 4);
        if (sd) bits(dif < 0 ? dif - 1 : dif, sd);
        // AC
        let corrida = 0;
        for (let k = 1; k < 64; k++) {
          const v = quant[ZIGZAG[k]];
          if (v === 0) { corrida++; continue; }
          while (corrida > 15) { bits(AC_CODIGO[0xf0], 8); corrida -= 16; }
          const s = categoria(v);
          bits(AC_CODIGO[(corrida << 4) | s], 8);
          bits(v < 0 ? v - 1 : v, s);
          corrida = 0;
        }
        if (corrida > 0) bits(AC_CODIGO[0x00], 8);
      }
    }
  }
  if (nb > 0) bits(0x7f, 8 - nb);
  out[n++] = 0xff; out[n++] = 0xd9; // EOI
  return out.subarray(0, n);
}

function argumento(nome: string, padrao: string): string {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : padrao;
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const quantidade = Number(argumento('quantidade', '40'));
  const pasta = resolve(argumento('saida', resolve(import.meta.dirname, '..', '.dados', 'imagens-sinteticas')));
  mkdirSync(pasta, { recursive: true });
  // Calibracao: tamanho cresce com o ruido; usa passo 1 (qualidade maxima) e ajusta a amplitude.
  let ruido = Number(argumento('ruido', '20'));
  const alvo = (ALVO_MIN + ALVO_MAX) / 2;
  for (let i = 1; i <= quantidade; i++) {
    const t0 = Date.now();
    let jpg = codificarJpeg(i, ruido, PASSO);
    let tentativas = 1;
    while ((jpg.length < ALVO_MIN || jpg.length > ALVO_MAX) && tentativas < 8) {
      // Interpolacao simples: tamanho aproximadamente proporcional a log2(ruido)+const
      ruido = Math.max(1, Math.min(120, ruido * Math.sqrt(alvo / jpg.length)));
      jpg = codificarJpeg(i, ruido, PASSO);
      tentativas++;
    }
    const nome = `sintetica-${String(i).padStart(3, '0')}.jpg`;
    writeFileSync(resolve(pasta, nome), jpg);
    console.log(`${nome}\t${statSync(resolve(pasta, nome)).size}\tbytes\truido=${ruido.toFixed(1)}\t${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}
