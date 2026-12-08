// G02 (TSK-0054): links assinados de arquivo. Chave fictia de teste (nao e segredo de verdade).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ChavesLinks, ErroChave, MAX_VALIDADE_SEG, assinarLink, decodificarChave, derivarChave, verificarLink, vinculoConfere, vinculoDaSessao,
} from "../src/nucleo/links-assinados.ts";

const SEGREDO = new Uint8Array(32).map((_, i) => (i * 13 + 5) & 255); // valor FICTICIO de teste
const OUTRO = new Uint8Array(32).map((_, i) => (i * 17 + 9) & 255);
const OBJ = "00000000-0000-4000-8000-000000000042";
const AGORA = new Date("2027-01-10T12:00:00.000Z");
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function chaves(seg = SEGREDO) { return ChavesLinks.derivar(seg); }
const base = { estudioId: "estudio-a", galeriaId: "galeria-x", objetoId: OBJ, variante: "previa" as const, tipo: "cliente" as const, sessaoId: "s".repeat(64), validadeSeg: 300 };

test("decodificarChave: aceita base64/base64url com 32 bytes ou mais; recusa curta, vazia, nao-base64 e nao-texto", () => {
  assert.equal(decodificarChave(btoa(String.fromCharCode(...SEGREDO))).length, 32);
  assert.equal(decodificarChave(b64u(SEGREDO)).length, 32);
  assert.equal(decodificarChave(b64u(new Uint8Array(64))).length, 64);
  for (const ruim of [undefined, null, 5, "", "   ", "curta", b64u(new Uint8Array(31)), "a".repeat(40), "!!!!".repeat(20), "chave com espaco ".repeat(5), "=".repeat(50)] as unknown[]) {
    assert.throws(() => decodificarChave(ruim), ErroChave, String(ruim));
  }
});

test("HKDF: a chave dos links e DERIVADA e separada da chave do codigo (mesmo segredo, propositos diferentes, MACs diferentes)", async () => {
  const k1 = await derivarChave(SEGREDO, "links");
  const k2 = await derivarChave(SEGREDO, "codigo");
  const k3 = await derivarChave(OUTRO, "links");
  const msg = new TextEncoder().encode("mensagem");
  const mac = async (k: CryptoKey) => b64u(new Uint8Array(await crypto.subtle.sign("HMAC", k, msg)));
  const [m1, m2, m3, m1b] = [await mac(k1), await mac(k2), await mac(k3), await mac(await derivarChave(SEGREDO, "links"))];
  assert.equal(m1, m1b, "derivacao deterministica");
  assert.notEqual(m1, m2, "links e codigo nao compartilham chave");
  assert.notEqual(m1, m3, "segredos diferentes, chaves diferentes");
  // a chave derivada nao e extraivel e nao e o segredo bruto
  assert.equal(k1.extractable, false);
  await assert.rejects(derivarChave(SEGREDO, ""), /proposito/);
  await assert.rejects(derivarChave(new Uint8Array(31), "links"), ErroChave);
  // o codigo-fonte usa HKDF (e nao HMAC direto com o segredo)
  const fonte = readFileSync(new URL("../src/nucleo/links-assinados.ts", import.meta.url), "utf8");
  assert.match(fonte, /HKDF/);
});

test("link valido: assina e verifica; carrega estudio, galeria, objeto, variante, tipo de sessao e vinculo", async () => {
  const c = await chaves();
  const token = await assinarLink(c, base, AGORA);
  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
  const r = await verificarLink(c, token, AGORA);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual({ ...r.dados, vinculo: "" }, {
    estudioId: "estudio-a", galeriaId: "galeria-x", objetoId: OBJ, variante: "previa", tipo: "cliente", vinculo: "", expiraEm: Math.floor(AGORA.getTime() / 1000) + 300,
  });
  assert.equal(await vinculoConfere(c, r.dados, base.sessaoId), true);
  assert.equal(await vinculoConfere(c, r.dados, "x".repeat(64)), false, "outro cookie/sessao");
  assert.notEqual(r.dados.vinculo, await vinculoDaSessao(c, "fotografa", base.sessaoId), "o tipo de sessao entra no vinculo");
  // tokens sao diferentes para dados diferentes e iguais para os mesmos
  assert.equal(await assinarLink(c, base, AGORA), token);
  assert.notEqual(await assinarLink(c, { ...base, variante: "miniatura" }, AGORA), token);
});

test("NEGADO: 1 caractere alterado em QUALQUER posicao do token (dados ou assinatura), inclusive os bits nao usados do ultimo caractere", async () => {
  const c = await chaves();
  const token = await assinarLink(c, base, AGORA);
  const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let tentativas = 0;
  for (let i = 0; i < token.length; i++) {
    if (token[i] === ".") continue;
    const candidatos = i >= token.length - 2 || token[i + 1] === "." || i === token.indexOf(".") - 1 ? [...alfabeto] : ["A", "B", "z", "-", "_", "0"];
    for (const ch of candidatos) {
      if (ch === token[i]) continue;
      const adulterado = token.slice(0, i) + ch + token.slice(i + 1);
      tentativas++;
      const r = await verificarLink(c, adulterado, AGORA);
      assert.equal(r.ok, false, `posicao ${i} -> ${ch}: o token adulterado foi aceito`);
    }
  }
  assert.ok(tentativas > 500, `poucas tentativas: ${tentativas}`);
  // remover/acrescentar caractere, trocar partes e emendar
  const [dados, mac] = token.split(".");
  for (const t of [token.slice(0, -1), token + "A", `${mac}.${dados}`, `${dados}.${mac}.${mac}`, dados, `.${mac}`, `${dados}.`, `${dados}.${"A".repeat(43)}`, `${dados.slice(0, -1)}.${mac}`, ""]) {
    assert.equal((await verificarLink(c, t, AGORA)).ok, false, t.slice(0, 30));
  }
  // controle positivo: o token original continua valido
  assert.equal((await verificarLink(c, token, AGORA)).ok, true);
});

test("NEGADO: link vencido (relogio simulado), inclusive no segundo exato; e link com validade fora do limite nao e assinado", async () => {
  const c = await chaves();
  const token = await assinarLink(c, base, AGORA); // 300 s
  const em = (s: number) => new Date(AGORA.getTime() + s * 1000);
  assert.equal((await verificarLink(c, token, em(0))).ok, true);
  assert.equal((await verificarLink(c, token, em(299))).ok, true);
  const venceu = await verificarLink(c, token, em(300));
  assert.deepEqual(venceu, { ok: false, motivo: "expirado" });
  assert.equal((await verificarLink(c, token, em(301))).ok, false);
  assert.equal((await verificarLink(c, token, em(86400))).ok, false);
  // relogio voltando muito (token "do futuro" alem do maximo) tambem e recusado
  assert.equal((await verificarLink(c, token, new Date(AGORA.getTime() - 2 * MAX_VALIDADE_SEG * 1000))).ok, false);
  for (const v of [0, -1, 1.5, NaN, MAX_VALIDADE_SEG + 1, 1e9]) await assert.rejects(assinarLink(c, { ...base, validadeSeg: v }, AGORA), /validade/, String(v));
});

test("NEGADO: assinado com OUTRA chave (outro segredo) ou com a chave de outro proposito", async () => {
  const c = await chaves();
  const token = await assinarLink(c, base, AGORA);
  assert.equal((await verificarLink(await chaves(OUTRO), token, AGORA)).ok, false);
  const doCodigo = new ChavesLinks(await derivarChave(SEGREDO, "codigo"));
  assert.equal((await verificarLink(doCodigo, token, AGORA)).ok, false, "chave do codigo nao valida links");
  assert.equal((await verificarLink(doCodigo, await assinarLink(doCodigo, base, AGORA), AGORA)).ok, true, "controle: a propria chave valida");
});

test("NEGADO: conteudo assinado MAS invalido (objeto fora do formato UUID, variante/tipo desconhecidos, campos faltando) e rejeitado na verificacao", async () => {
  const c = await chaves();
  const assinarBruto = async (payload: unknown) => {
    const p = b64u(new TextEncoder().encode(JSON.stringify(payload)));
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", c.links, new TextEncoder().encode(`arquivo.v1.${p}`)));
    return `${p}.${b64u(mac)}`;
  };
  const x = Math.floor(AGORA.getTime() / 1000) + 100;
  const ok = { v: 1, e: "estudio-a", g: "galeria-x", o: OBJ, r: "previa", x, t: "c", s: "AAAA" };
  assert.equal((await verificarLink(c, await assinarBruto(ok), AGORA)).ok, true, "controle: payload bem formado e aceito");
  const ruins: Array<[string, unknown]> = [
    ["objeto com ..", { ...ok, o: "../../.dados/banco" }], ["objeto com barra invertida", { ...ok, o: "..\\x" }], ["objeto C:\\", { ...ok, o: "C:\\Windows\\win.ini" }],
    ["objeto CON", { ...ok, o: "CON" }], ["objeto ::$DATA", { ...ok, o: `${OBJ}::$DATA` }], ["objeto %2e%2e", { ...ok, o: "%2e%2e%2fx" }],
    ["objeto dupla codificacao", { ...ok, o: "%252e%252e" }], ["objeto NUL", { ...ok, o: `${OBJ}\0` }], ["objeto maiusculo", { ...ok, o: "ABCDEF01-0000-4000-8000-000000000001" }],
    ["variante estranha", { ...ok, r: "original" }], ["tipo estranho", { ...ok, t: "admin" }], ["versao", { ...ok, v: 2 }],
    ["sem estudio", { ...ok, e: undefined }], ["estudio vazio", { ...ok, e: "" }], ["estudio enorme", { ...ok, e: "x".repeat(500) }], ["estudio nao-texto", { ...ok, e: 5 }],
    ["expiracao nao inteira", { ...ok, x: 1.5 }], ["expiracao texto", { ...ok, x: "9999999999" }], ["campo extra", { ...ok, extra: 1 }], ["nao e objeto", [1, 2]], ["nulo", null],
  ];
  for (const [nome, payload] of ruins) {
    const r = await verificarLink(c, await assinarBruto(payload), AGORA);
    assert.equal(r.ok, false, nome);
  }
  // JSON invalido assinado
  const p = b64u(new TextEncoder().encode("{nao e json"));
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", c.links, new TextEncoder().encode(`arquivo.v1.${p}`)));
  assert.equal((await verificarLink(c, `${p}.${b64u(mac)}`, AGORA)).ok, false);
});

test("assinarLink recusa dados invalidos na origem (objeto fora do formato, variante, tipo, sessao vazia)", async () => {
  const c = await chaves();
  for (const ruim of [{ objetoId: "../x" }, { objetoId: "CON" }, { variante: "original" }, { tipo: "admin" }, { sessaoId: "" }, { estudioId: "" }, { galeriaId: "" }] as Array<Record<string, unknown>>) {
    await assert.rejects(assinarLink(c, { ...base, ...ruim } as never, AGORA), JSON.stringify(ruim));
  }
});

test("tokens de formato estranho (tamanho, caracteres, tipo) sao recusados sem excecao", async () => {
  const c = await chaves();
  for (const t of ["x", "..", "a.b", "a".repeat(5000), "%2e%2e.%2e%2e", "a b.c", "\0.\0", "é.é", "\\..\\x", "\n", undefined, null, 5, {}] as unknown[]) {
    assert.equal((await verificarLink(c, t as string, AGORA)).ok, false);
  }
});

test("HMAC verificado por crypto.subtle.verify (tempo constante): o codigo usa verify e as chaves nao sao extraiveis", async () => {
  const fonte = readFileSync(new URL("../src/nucleo/links-assinados.ts", import.meta.url), "utf8");
  assert.match(fonte, /crypto\.subtle\.verify\(/);
  // a funcao de verificacao nao recalcula o MAC com sign() para comparar com ===
  const corpo = /export async function verificarLink[\s\S]*?\n}\n/.exec(fonte)?.[0] ?? "";
  assert.ok(corpo.length > 100, "funcao verificarLink nao encontrada");
  assert.ok(!/subtle\.sign\(/.test(corpo), "verificarLink nao pode usar sign() + comparacao");
  assert.ok(!/timingSafeEqual|===\s*mac|mac\s*===/.test(corpo));
  // comportamento: espiona crypto.subtle.verify e conta chamadas na verificacao e no vinculo
  const c = await chaves();
  const token = await assinarLink(c, base, AGORA);
  const original = crypto.subtle.verify.bind(crypto.subtle);
  let chamadas = 0;
  (crypto.subtle as unknown as { verify: unknown }).verify = (...a: unknown[]) => { chamadas++; return (original as (...x: unknown[]) => unknown)(...a); };
  try {
    const r = await verificarLink(c, token, AGORA);
    assert.equal(chamadas, 1, "verificarLink chama crypto.subtle.verify exatamente 1 vez");
    assert.ok(r.ok);
    if (r.ok) { await vinculoConfere(c, r.dados, base.sessaoId); assert.equal(chamadas, 2, "vinculoConfere tambem usa verify"); }
  } finally { (crypto.subtle as unknown as { verify: unknown }).verify = original; }
});
