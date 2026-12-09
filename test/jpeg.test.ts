// G05 (TSK-0057, plano galeria.md secao 11 item 6): inspecao de JPEG por MARCADORES. Imagens sinteticas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inspecionarJpeg, validadorFluxoJpeg } from "../src/nucleo/jpeg.ts";
import { jpegSintetico } from "./jpeg-sintetico.ts";

test("JPEG valido: assinatura FF D8 FF, dimensoes lidas do SOF (nao do cliente), EOI no fim", () => {
  const r = inspecionarJpeg(jpegSintetico({ largura: 2048, altura: 1365 }));
  assert.deepEqual(r, { ok: true, largura: 2048, altura: 1365 });
  assert.deepEqual(inspecionarJpeg(jpegSintetico({ largura: 400, altura: 267, bytes: 50_000 })), { ok: true, largura: 400, altura: 267 });
});

test("recusa: sem assinatura JPEG (HTML, PNG, texto, vazio, so SOI)", () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  for (const ruim of [enc("<html><script>alert(1)</script></html>"), Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), enc("GIF89a"), new Uint8Array(0), Uint8Array.from([0xff, 0xd8]), Uint8Array.from([0xff, 0xd8, 0x00, 0xff])]) {
    const r = inspecionarJpeg(ruim);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.motivo, "assinatura");
  }
});

test("recusa APP1 (Exif/XMP/GPS), segmentos de aplicativo desconhecidos e texto Exif/GPS em comentario", () => {
  assert.deepEqual(inspecionarJpeg(jpegSintetico({ largura: 100, altura: 100, app1: true })), { ok: false, motivo: "app1_exif" });
  assert.deepEqual(inspecionarJpeg(jpegSintetico({ largura: 100, altura: 100, app13: true })), { ok: false, motivo: "segmento_proibido" });
  assert.deepEqual(inspecionarJpeg(jpegSintetico({ largura: 100, altura: 100, exifNoComentario: true })), { ok: false, motivo: "texto_de_localizacao" });
  assert.deepEqual(inspecionarJpeg(jpegSintetico({ largura: 100, altura: 100, gpsNoComentario: true })), { ok: false, motivo: "texto_de_localizacao" });
});

test("recusa APP1 ESCONDIDO depois do SOS (varre os marcadores do arquivo inteiro, nao so o cabecalho)", () => {
  const base = jpegSintetico({ largura: 100, altura: 100, bytes: 300 });
  const meio = base.length - 2; // antes do EOI
  const app1 = Uint8Array.from([0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
  const montado = new Uint8Array(base.length + app1.length);
  montado.set(base.slice(0, meio), 0); montado.set(app1, meio); montado.set(base.slice(meio), meio + app1.length);
  assert.deepEqual(inspecionarJpeg(montado), { ok: false, motivo: "app1_exif" });
  // o mesmo arquivo sem o segmento e aceito (controle)
  assert.equal(inspecionarJpeg(base).ok, true);
});

test("exige o marcador de fim (EOI) no fim EXATO: cortado, sem EOI e bytes depois do EOI sao recusados", () => {
  assert.deepEqual(inspecionarJpeg(jpegSintetico({ largura: 100, altura: 100, semEoi: true })), { ok: false, motivo: "sem_eoi" });
  assert.deepEqual(inspecionarJpeg(jpegSintetico({ largura: 100, altura: 100, bytesDepoisDoEoi: true })), { ok: false, motivo: "bytes_apos_eoi" });
  const inteiro = jpegSintetico({ largura: 100, altura: 100, bytes: 500 });
  for (let corte = 4; corte < inteiro.length; corte += 7) assert.equal(inspecionarJpeg(inteiro.slice(0, corte)).ok, false, `cortado em ${corte}`);
});

test("entrada aleatoria nunca lanca excecao e nunca e aceita sem estrutura de JPEG", () => {
  let aceitos = 0;
  for (let i = 0; i < 400; i++) {
    const b = new Uint8Array(1 + (i * 37) % 300).map((_, j) => (j * 131 + i * 17) & 255);
    if (i % 3 === 0) { b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; }
    assert.doesNotThrow(() => { if (inspecionarJpeg(b).ok) aceitos++; });
  }
  assert.equal(aceitos, 0);
});

test("validador de fluxo (alta): assinatura no inicio e EOI no fim, mesmo com o arquivo em pedacos de 1 byte", () => {
  const ok = jpegSintetico({ largura: 6000, altura: 4000, bytes: 400 });
  const v = validadorFluxoJpeg();
  for (const byte of ok) v.examinar(Uint8Array.of(byte));
  assert.equal(v.assinaturaOk(), true); assert.equal(v.concluir(), true); assert.equal(v.assinaturaInvalida(), false);
  const sem = validadorFluxoJpeg(); sem.examinar(jpegSintetico({ largura: 10, altura: 10, semEoi: true }));
  assert.equal(sem.assinaturaOk(), true); assert.equal(sem.concluir(), false);
  const html = validadorFluxoJpeg(); html.examinar(new TextEncoder().encode("<html>")); assert.equal(html.assinaturaInvalida(), true); assert.equal(html.concluir(), false);
  const curto = validadorFluxoJpeg(); curto.examinar(Uint8Array.of(0xff, 0xd8)); assert.equal(curto.assinaturaInvalida(), false, "ainda faltam bytes para decidir"); assert.equal(curto.concluir(), false);
});
