// Web Worker da prova P0-B: recebe o JPEG (transferido), processa e devolve so as medidas.
importScripts("/provas/p0b/p0b-proc.js");
self.onmessage = async (ev) => {
  const { buffer, indice } = ev.data;
  try {
    const r = await self.P0B.processarFoto(buffer, indice);
    self.postMessage({ ok: true, resultado: r });
  } catch (e) {
    self.postMessage({ ok: false, indice: indice, erro: String(e && e.message ? e.message : e) });
  }
};
