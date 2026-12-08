// Prova P0-B: processamento de uma foto (script classico, usado no Worker e na pagina).
// Decodifica o JPEG inteiro, reduz para previa (lado maior 2048 px), aplica marca d'agua em
// mosaico e gera JPEG. Nada sai do navegador.
(function (g) {
  "use strict";
  const TEXTO = "Estúdio Exemplo · Cliente Fictícia · #0001";
  const LADO_MAIOR = 2048;
  const QUALIDADE = 0.8;

  function heap() {
    const m = g.performance && g.performance.memory;
    return m && typeof m.usedJSHeapSize === "number" ? m.usedJSHeapSize : null;
  }

  /** Marca em mosaico, translucida; angulo, deslocamento e opacidade variam por foto. */
  function aplicarMarca(ctx, w, h, indice) {
    const angulo = (-(18 + ((indice * 7) % 23)) * Math.PI) / 180;
    const opacidade = 0.22 + (indice % 5) * 0.03;
    const fs = Math.max(14, Math.round(w / 34));
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(angulo);
    ctx.font = "bold " + fs + "px sans-serif";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(TEXTO).width;
    const passoX = tw + fs * 2;
    const passoY = fs * 4;
    const deslX = (indice * 37) % passoX;
    const deslY = (indice * 53) % passoY;
    const diag = Math.hypot(w, h);
    ctx.lineWidth = Math.max(2, fs / 10);
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0,0,0," + opacidade + ")";
    ctx.fillStyle = "rgba(255,255,255," + opacidade + ")";
    let linha = 0;
    for (let y = -diag / 2 + deslY; y < diag / 2; y += passoY, linha++) {
      const meio = (linha % 2) * (passoX / 2);
      for (let x = -diag / 2 - passoX + meio + deslX; x < diag / 2; x += passoX) {
        ctx.strokeText(TEXTO, x, y);
        ctx.fillText(TEXTO, x, y);
      }
    }
    ctx.restore();
  }

  async function processarFoto(buffer, indice) {
    const t0 = performance.now();
    const bitmap = await createImageBitmap(new Blob([buffer], { type: "image/jpeg" }));
    const t1 = performance.now();
    const largOriginal = bitmap.width;
    const altOriginal = bitmap.height;
    const escala = Math.min(1, LADO_MAIOR / Math.max(largOriginal, altOriginal));
    const w = Math.max(1, Math.round(largOriginal * escala));
    const h = Math.max(1, Math.round(altOriginal * escala));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close(); // libera o original decodificado antes de seguir
    aplicarMarca(ctx, w, h, indice);
    const t2 = performance.now();
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: QUALIDADE });
    const t3 = performance.now();
    const tamanho = blob.size;
    canvas.width = 0;
    canvas.height = 0; // libera o buffer do canvas
    return {
      indice: indice,
      largOriginal: largOriginal,
      altOriginal: altOriginal,
      largPrevia: w,
      altPrevia: h,
      decodificarMs: t1 - t0,
      reduzirMarcarMs: t2 - t1,
      codificarMs: t3 - t2,
      processarMs: t3 - t0,
      tamanhoPreviaBytes: tamanho,
      heapBytes: heap(),
    };
  }

  g.P0B = { processarFoto: processarFoto, TEXTO: TEXTO, LADO_MAIOR: LADO_MAIOR, QUALIDADE: QUALIDADE };
})(typeof self !== "undefined" ? self : globalThis);
