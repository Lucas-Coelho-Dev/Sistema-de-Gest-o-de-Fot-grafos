// Inspecao de JPEG enviado (G05, TSK-0057; plano galeria.md secao 11 item 6). Somente APIs Web.
// O servidor NUNCA confia no navegador: percorre os MARCADORES do arquivo (inclusive depois de cada SOS), exige a assinatura
// FF D8 FF, o marcador de fim (EOI) no fim exato do arquivo, recusa APP1 (Exif/XMP/GPS), segmento de aplicativo desconhecido ou grande demais, comentario (COM), SOF duplicado e qualquer marcador fora da lista, e devolve as dimensoes lidas do SOF (nao as declaradas pelo cliente).

export type MotivoJpeg =
  | "assinatura" | "estrutura" | "sem_eoi" | "bytes_apos_eoi" | "sem_dimensoes"
  | "app1_exif" | "segmento_proibido" | "texto_de_localizacao" | "sof_duplicado";

export type ResultadoJpeg = { ok: true; largura: number; altura: number } | { ok: false; motivo: MotivoJpeg };

/** Segmentos de aplicativo aceitos: APP0 (JFIF), APP2 (perfil de cor ICC) e APP14 (Adobe). Todo o resto e recusado. */
const APP_PERMITIDOS = new Set([0xe0, 0xe2, 0xee]);
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** Segmentos estruturais aceitos alem dos SOF/APP/RSTn: DHT (C4), DAC (CC), DQT (DB), DRI (DD) e SOS (DA). COM (FE) e todo o resto sao recusados. */
const ESTRUTURAIS = new Set([0xc4, 0xcc, 0xdb, 0xdd, 0xda]);
/** Tamanho maximo do conteudo (sem os 2 bytes de tamanho) de cada APP aceito: JFIF 16, ICC ate 16 KB, Adobe 12. */
const LIMITE_APP: Record<number, number> = { 0xe0: 32, 0xe2: 16384, 0xee: 16 };

/** Procura o texto SEM diferenciar maiusculas de minusculas (Exif, EXIF, exif, GPS, gps...). */
function contem(b: Uint8Array, ini: number, fim: number, texto: string): boolean {
  const n = texto.length;
  const minus = (x: number) => (x >= 0x41 && x <= 0x5a ? x + 32 : x);
  for (let i = ini; i + n <= fim; i++) {
    let ok = true;
    for (let j = 0; j < n; j++) if (minus(b[i + j]) !== texto.toLowerCase().charCodeAt(j)) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

export function inspecionarJpeg(b: Uint8Array): ResultadoJpeg {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return { ok: false, motivo: "assinatura" };
  let i = 2; // aponta para o proximo marcador (FF xx)
  let largura = 0;
  let altura = 0;
  for (;;) {
    if (i >= b.length) return { ok: false, motivo: "sem_eoi" };
    if (b[i] !== 0xff) return { ok: false, motivo: "estrutura" };
    while (i < b.length && b[i] === 0xff) i++; // bytes de preenchimento
    if (i >= b.length) return { ok: false, motivo: "sem_eoi" };
    const m = b[i++];
    if (m === 0xd9) { // EOI: precisa ser o fim exato do arquivo
      if (i !== b.length) return { ok: false, motivo: "bytes_apos_eoi" };
      return largura > 0 && altura > 0 ? { ok: true, largura, altura } : { ok: false, motivo: "sem_dimensoes" };
    }
    if (m === 0x00 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xd8) { if (m === 0xd8 || m === 0x00) return { ok: false, motivo: "estrutura" }; continue; }
    if (i + 2 > b.length) return { ok: false, motivo: "estrutura" };
    const tam = (b[i] << 8) | b[i + 1];
    if (tam < 2 || i + tam > b.length) return { ok: false, motivo: "estrutura" };
    const ini = i + 2;
    const fim = i + tam;
    if (m === 0xe1) return { ok: false, motivo: "app1_exif" };
    if (m >= 0xe0 && m <= 0xef) {
      if (!APP_PERMITIDOS.has(m)) return { ok: false, motivo: "segmento_proibido" };
      if (tam - 2 > LIMITE_APP[m]) return { ok: false, motivo: "segmento_proibido" }; // payload livre grande demais
      if (contem(b, ini, fim, "Exif") || contem(b, ini, fim, "GPS")) return { ok: false, motivo: "texto_de_localizacao" };
    } else if (SOF.has(m)) {
      if (tam < 8) return { ok: false, motivo: "estrutura" };
      if (largura !== 0) return { ok: false, motivo: "sof_duplicado" };
      altura = (b[ini + 1] << 8) | b[ini + 2]; largura = (b[ini + 3] << 8) | b[ini + 4];
      if (largura === 0 || altura === 0) return { ok: false, motivo: "sem_dimensoes" };
    } else if (!ESTRUTURAIS.has(m)) {
      return { ok: false, motivo: "segmento_proibido" }; // COM (FE), 0x02-0xBF, 0xF0-0xFD e demais desconhecidos
    }
    i = fim;
    if (m === 0xda) { // SOS: dados comprimidos ate o proximo marcador "de verdade"
      if (largura === 0) return { ok: false, motivo: "sem_dimensoes" };
      for (;;) {
        if (i >= b.length) return { ok: false, motivo: "sem_eoi" };
        if (b[i] !== 0xff) { i++; continue; }
        const n = b[i + 1];
        if (n === undefined) return { ok: false, motivo: "sem_eoi" };
        if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) { i += 2; continue; }
        if (n === 0xff) { i++; continue; }
        break; // marcador real em i
      }
    }
  }
}

/** Para a "alta", que passa pelo fluxo sem ser guardada na memoria: so assinatura no inicio e EOI no fim. */
export function validadorFluxoJpeg(): { examinar(parte: Uint8Array): void; concluir(): boolean; assinaturaOk(): boolean; assinaturaInvalida(): boolean } {
  let total = 0;
  let inicio = new Uint8Array(0);
  let cauda = new Uint8Array(0);
  return {
    examinar(parte: Uint8Array) {
      if (inicio.length < 3) { const junto = new Uint8Array(inicio.length + parte.length); junto.set(inicio); junto.set(parte, inicio.length); inicio = junto.slice(0, 3); }
      const junta = new Uint8Array(cauda.length + parte.length);
      junta.set(cauda); junta.set(parte, cauda.length);
      cauda = junta.slice(Math.max(0, junta.length - 2));
      total += parte.length;
    },
    assinaturaOk: () => inicio.length >= 3 && inicio[0] === 0xff && inicio[1] === 0xd8 && inicio[2] === 0xff,
    assinaturaInvalida: () => inicio.length >= 3 && !(inicio[0] === 0xff && inicio[1] === 0xd8 && inicio[2] === 0xff),
    concluir: () => total >= 4 && inicio[0] === 0xff && inicio[1] === 0xd8 && inicio[2] === 0xff && cauda.length === 2 && cauda[0] === 0xff && cauda[1] === 0xd9,
  };
}

export const MENSAGEM_JPEG: Record<MotivoJpeg, string> = {
  assinatura: "O arquivo não é uma foto JPEG.",
  estrutura: "O arquivo JPEG está incompleto ou danificado.",
  sem_eoi: "O arquivo JPEG está cortado (sem marcador de fim).",
  bytes_apos_eoi: "O arquivo JPEG tem bytes depois do fim da imagem.",
  sem_dimensoes: "Não foi possível ler as dimensões da foto.",
  app1_exif: "A prévia não pode conter dados da câmera (EXIF, XMP ou localização).",
  segmento_proibido: "A prévia contém dados extras que não são aceitos.",
  texto_de_localizacao: "A prévia não pode conter dados da câmera ou de localização.",
  sof_duplicado: "O arquivo JPEG tem mais de um cabeçalho de imagem e não é aceito.",
};
