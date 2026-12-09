// JPEGs SINTETICOS minimos para testes do servidor (G05): estrutura valida de marcadores (SOI, APP0, SOF0, SOS, EOI), sem imagem real.
// O servidor so le marcadores; o decodificador de verdade (navegador) e testado nos e2e com JPEG real.
export interface OpcoesJpeg {
  largura: number; altura: number;
  /** Tamanho total desejado em bytes (preenche os dados comprimidos). */
  bytes?: number;
  app1?: boolean; exifNoComentario?: boolean; gpsNoComentario?: boolean; app13?: boolean; semEoi?: boolean; bytesDepoisDoEoi?: boolean; progressivoComApp1Depois?: boolean;
  semente?: number;
}

const u16 = (n: number) => [(n >> 8) & 255, n & 255];

export function jpegSintetico(o: OpcoesJpeg): Uint8Array {
  const partes: number[] = [0xff, 0xd8];
  partes.push(0xff, 0xe0, ...u16(16), 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0); // APP0 JFIF
  if (o.app1) { const t = [...new TextEncoder().encode("Exif\0\0MM\0*GPS")]; partes.push(0xff, 0xe1, ...u16(t.length + 2), ...t); }
  if (o.app13) { const t = [...new TextEncoder().encode("Photoshop 3.0")]; partes.push(0xff, 0xed, ...u16(t.length + 2), ...t); }
  if (o.exifNoComentario || o.gpsNoComentario) { const t = [...new TextEncoder().encode(o.exifNoComentario ? "Exif camera" : "GPS 23.5S 46.6W")]; partes.push(0xff, 0xfe, ...u16(t.length + 2), ...t); }
  partes.push(0xff, 0xc0, ...u16(17), 8, ...u16(o.altura), ...u16(o.largura), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1); // SOF0
  partes.push(0xff, 0xda, ...u16(12), 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0); // SOS
  const rodape = (o.semEoi ? 0 : 2) + (o.bytesDepoisDoEoi ? 4 : 0);
  const miolo = Math.max(1, (o.bytes ?? partes.length + 400 + rodape) - partes.length - rodape);
  const sem = o.semente ?? 1;
  const dados = new Uint8Array(miolo);
  for (let i = 0; i < miolo; i++) dados[i] = ((i * 31 + sem * 17) % 251) & 0xfe; // nunca 0xFF: nao cria marcadores
  const saida = new Uint8Array(partes.length + miolo + rodape);
  saida.set(partes, 0);
  saida.set(dados, partes.length);
  let fim = partes.length + miolo;
  if (!o.semEoi) { saida[fim++] = 0xff; saida[fim++] = 0xd9; }
  if (o.bytesDepoisDoEoi) { saida.set([1, 2, 3, 4], fim); }
  return saida;
}

/** Tres JPEGs de uma foto (alta, previa, miniatura) com tamanhos exatos. */
export function trioDeFoto(semente: number, tamanhos = { alta: 3000, previa: 2000, miniatura: 900 }, dims = { l: 1536, a: 1024 }) {
  return {
    alta: jpegSintetico({ largura: 6000, altura: 4000, bytes: tamanhos.alta, semente }),
    previa: jpegSintetico({ largura: dims.l, altura: dims.a, bytes: tamanhos.previa, semente: semente + 1 }),
    miniatura: jpegSintetico({ largura: 400, altura: 267, bytes: tamanhos.miniatura, semente: semente + 2 }),
    largura: dims.l, altura: dims.a,
  };
}
