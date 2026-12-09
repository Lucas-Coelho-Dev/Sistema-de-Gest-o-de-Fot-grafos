// Bateria de CONTRATO do armazenamento de objetos (G02, TSK-0054): qualquer adaptador de ArmazenamentoObjetos
// (memoria e pasta local hoje; R2 na Fase 2) deve passar a MESMA bateria. Dados sinteticos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ErroArmazenamento, type ArmazenamentoObjetos } from "../src/nucleo/armazenamento.ts";

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function fluxoDe(...partes: Uint8Array[]): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) { if (i < partes.length) c.enqueue(partes[i++]); else c.close(); },
  });
}

/** Fluxo "infinito" (como um envio malicioso): conta quantos pedacos foram puxados e se o consumidor cancelou. */
export function fluxoInfinito(tamanhoPedaco: number) {
  const estado = { puxados: 0, cancelado: false };
  const fluxo = new ReadableStream<Uint8Array>({
    pull(c) { estado.puxados++; c.enqueue(new Uint8Array(tamanhoPedaco).fill(7)); },
    cancel() { estado.cancelado = true; },
  });
  return { fluxo, estado };
}

export async function lerTudo(fluxo: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const partes: Uint8Array[] = [];
  const r = fluxo.getReader();
  for (;;) { const { done, value } = await r.read(); if (done) break; partes.push(value); }
  const total = partes.reduce((n, p) => n + p.length, 0);
  const saida = new Uint8Array(total);
  let o = 0;
  for (const p of partes) { saida.set(p, o); o += p.length; }
  return saida;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Chaves (nomes) que NUNCA podem virar caminho/objeto: travessia de pastas, formas do Windows, NUL, codificacao dupla. */
export const CHAVES_HOSTIS: string[] = [
  "", " ", "a", "..", "../x", "..\\x", "..\\..\\..\\Windows\\win.ini", "/etc/passwd", "C:\\Windows\\win.ini", "C:/Windows/win.ini", "\\\\servidor\\share\\x",
  "CON", "NUL", "PRN", "AUX", "COM1", "LPT1", "CON.jpg", "nul.txt",
  `${uuid(1)}::$DATA`, `${uuid(1)}:ads`, `${uuid(1)}.`, `${uuid(1)} `, ` ${uuid(1)}`, `${uuid(1)}\n`, `${uuid(1)}\r\n`, `${uuid(1)}\0`, `\0${uuid(1)}`, `${uuid(1)}\0.jpg`,
  `${uuid(1)}/..`, `${uuid(1)}/`, `./${uuid(1)}`, `x/${uuid(1)}`, `${uuid(1)}\\x`, `${uuid(1)}.jpg`,
  "%2e%2e", "%2e%2e%2f", "%2e%2e/%2e%2e", "%252e%252e%252f", "..%2f", "%2e%2e%5c", "..%5c", "%00", `${uuid(1)}%00`, `${uuid(1)}%2f..`,
  "ABCDEF01-0000-4000-8000-000000000001", uuid(1).replace(/-/g, ""), uuid(1).slice(1), `${uuid(1)}0`, "z".repeat(36), "0".repeat(36),
  "00000000-0000-4000-8000-00000000000g", "\u0660\u0660\u0660\u0660\u0660\u0660\u0660\u0660-0000-4000-8000-000000000001", "x".repeat(5000),
];

export function contratoArmazenamento(nome: string, criar: () => Promise<{ armazenamento: ArmazenamentoObjetos; limpar(): Promise<void>; contar?: () => Promise<number> }>) {
  const bytes = (n: number, v = 1) => new Uint8Array(n).map((_, i) => (i * 7 + v) & 255);

  test(`contrato ${nome}: reservar, gravar, ler, tamanhoReal e excluir devolvem exatamente os mesmos bytes (com sha256 correto)`, async () => {
    const { armazenamento: a, limpar } = await criar();
    try {
      const chave = uuid(10);
      const dados = bytes(1000);
      assert.equal(await a.tamanhoReal(chave), null);
      assert.equal(await a.ler(chave), null);
      await a.reservar(chave, 1500);
      const r = await a.gravar(chave, fluxoDe(dados.slice(0, 300), dados.slice(300, 777), dados.slice(777)));
      assert.equal(r.bytes, 1000);
      assert.equal(r.sha256, hex(await crypto.subtle.digest("SHA-256", dados)));
      assert.equal(await a.tamanhoReal(chave), 1000);
      const lido = await a.ler(chave);
      assert.ok(lido);
      assert.equal(lido.bytes, 1000);
      assert.deepEqual(await lerTudo(lido.fluxo), dados);
      // ler duas vezes devolve de novo (nao consome)
      assert.deepEqual(await lerTudo((await a.ler(chave))!.fluxo), dados);
      assert.equal(await a.excluir(chave), true);
      assert.equal(await a.excluir(chave), false, "excluir e idempotente (2a vez: false)");
      assert.equal(await a.ler(chave), null);
      assert.equal(await a.tamanhoReal(chave), null);
    } finally { await limpar(); }
  });

  test(`contrato ${nome}: o tamanho e contado pelo fluxo REAL (nao pelo declarado); arquivo vazio e aceito e ocupa 0 byte`, async () => {
    const { armazenamento: a, limpar } = await criar();
    try {
      await a.reservar(uuid(11), 10);
      assert.equal((await a.gravar(uuid(11), fluxoDe(new Uint8Array(0)))).bytes, 0);
      assert.equal(await a.tamanhoReal(uuid(11)), 0);
      await a.reservar(uuid(12), 10);
      assert.equal((await a.gravar(uuid(12), fluxoDe(bytes(10)))).bytes, 10, "exatamente o reservado e permitido");
    } finally { await limpar(); }
  });

  test(`contrato ${nome}: envio ACIMA do reservado e CORTADO e recusado (nada fica gravado, fluxo cancelado, reenvio permitido)`, async () => {
    const { armazenamento: a, limpar, contar } = await criar();
    try {
      const chave = uuid(20);
      await a.reservar(chave, 100);
      await assert.rejects(a.gravar(chave, fluxoDe(bytes(60), bytes(60))), (e: unknown) => e instanceof ErroArmazenamento && e.codigo === "limite_excedido");
      assert.equal(await a.ler(chave), null, "nada gravado apos o corte");
      assert.equal(await a.tamanhoReal(chave), null);
      // 1 byte a mais tambem e recusado
      await assert.rejects(a.gravar(chave, fluxoDe(bytes(101))), (e: unknown) => e instanceof ErroArmazenamento && e.codigo === "limite_excedido");
      // fluxo infinito: o corte acontece cedo (nao le o fluxo inteiro) e o fluxo de origem e cancelado
      const { fluxo, estado } = fluxoInfinito(64);
      await assert.rejects(a.gravar(chave, fluxo), (e: unknown) => e instanceof ErroArmazenamento && e.codigo === "limite_excedido");
      assert.ok(estado.puxados <= 4, `leu ${estado.puxados} pedacos de 64 bytes para um limite de 100: o corte deve ser imediato`);
      assert.equal(estado.cancelado, true, "o fluxo do envio deve ser cancelado");
      assert.equal(await a.tamanhoReal(chave), null);
      if (contar) assert.equal(await contar(), 0, "nenhum arquivo (nem temporario) sobra");
      // a reserva continua valida: um envio dentro do limite funciona
      assert.equal((await a.gravar(chave, fluxoDe(bytes(100)))).bytes, 100);
    } finally { await limpar(); }
  });

  test(`contrato ${nome}: gravar sem reserva, regravar e reserva invalida sao recusados`, async () => {
    const { armazenamento: a, limpar } = await criar();
    try {
      await assert.rejects(a.gravar(uuid(30), fluxoDe(bytes(5))), (e: unknown) => e instanceof ErroArmazenamento && e.codigo === "sem_reserva");
      for (const ruim of [0, -1, 1.5, NaN, Infinity, "10", null, undefined] as unknown[]) {
        await assert.rejects(a.reservar(uuid(31), ruim as number), (e: unknown) => e instanceof ErroArmazenamento && e.codigo === "reserva_invalida", String(ruim));
      }
      await a.reservar(uuid(32), 50);
      await a.gravar(uuid(32), fluxoDe(bytes(5)));
      await assert.rejects(a.gravar(uuid(32), fluxoDe(bytes(5, 9))), (e: unknown) => e instanceof ErroArmazenamento);
      assert.deepEqual(await lerTudo((await a.ler(uuid(32)))!.fluxo), bytes(5), "o conteudo original nao foi sobrescrito");
    } finally { await limpar(); }
  });

  test(`contrato ${nome}: DOIS ENVIOS SIMULTANEOS da mesma chave: so um vence (criacao exclusiva), o outro recebe ja_existe e o conteudo e o do vencedor`, async () => {
    const { armazenamento: a, limpar, contar } = await criar();
    try {
      const chave = uuid(40);
      await a.reservar(chave, 100000);
      const A = bytes(60000, 3);
      const B = bytes(60000, 11);
      // pedacos pequenos entrelacam as duas gravacoes de verdade
      const em = (d: Uint8Array) => fluxoDe(...Array.from({ length: 60 }, (_, i) => d.slice(i * 1000, (i + 1) * 1000)));
      const resultados = await Promise.allSettled([a.gravar(chave, em(A)), a.gravar(chave, em(B))]);
      const ok = resultados.filter((r) => r.status === "fulfilled");
      const falhas = resultados.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      assert.equal(ok.length, 1, "exatamente um envio vence");
      assert.equal(falhas.length, 1);
      assert.ok(falhas[0].reason instanceof ErroArmazenamento && falhas[0].reason.codigo === "ja_existe", `perdedor: ${String(falhas[0].reason)}`);
      const lido = await lerTudo((await a.ler(chave))!.fluxo);
      const vencedor = resultados[0].status === "fulfilled" ? A : B;
      assert.deepEqual(lido, vencedor, "o conteudo gravado e inteiro e e o do vencedor (sem mistura)");
      assert.equal((ok[0] as PromiseFulfilledResult<{ sha256: string }>).value.sha256, hex(await crypto.subtle.digest("SHA-256", vencedor)));
      if (contar) assert.equal(await contar(), 1, "so o arquivo do vencedor; nenhum temporario sobra");
    } finally { await limpar(); }
  });

  test(`contrato ${nome}: chaves hostis (.., ..\\, C:\\, CON/NUL, ::$DATA, %2e%2e, dupla codificacao, NUL, fora do formato UUID) sao recusadas em TODAS as operacoes`, async () => {
    const { armazenamento: a, limpar, contar } = await criar();
    try {
      const chaveErro = (e: unknown) => e instanceof ErroArmazenamento && e.codigo === "chave_invalida";
      for (const ruim of CHAVES_HOSTIS) {
        const rotulo = JSON.stringify(ruim).slice(0, 60);
        await assert.rejects(a.reservar(ruim, 10), chaveErro, `reservar ${rotulo}`);
        await assert.rejects(a.gravar(ruim, fluxoDe(bytes(1))), chaveErro, `gravar ${rotulo}`);
        await assert.rejects(a.ler(ruim), chaveErro, `ler ${rotulo}`);
        await assert.rejects(a.tamanhoReal(ruim), chaveErro, `tamanhoReal ${rotulo}`);
        await assert.rejects(a.excluir(ruim), chaveErro, `excluir ${rotulo}`);
      }
      for (const ruim of [undefined, null, 5, {}, [], ["x"]] as unknown[]) await assert.rejects(a.ler(ruim as string), chaveErro);
      if (contar) assert.equal(await contar(), 0, "nada foi criado por chave hostil");
    } finally { await limpar(); }
  });

  test(`contrato ${nome}: objetos de chaves diferentes sao independentes`, async () => {
    const { armazenamento: a, limpar } = await criar();
    try {
      await a.reservar(uuid(40), 100); await a.reservar(uuid(41), 100);
      await a.gravar(uuid(40), fluxoDe(bytes(10, 1)));
      await a.gravar(uuid(41), fluxoDe(bytes(20, 2)));
      assert.deepEqual(await lerTudo((await a.ler(uuid(40)))!.fluxo), bytes(10, 1));
      assert.deepEqual(await lerTudo((await a.ler(uuid(41)))!.fluxo), bytes(20, 2));
      await a.excluir(uuid(40));
      assert.equal(await a.tamanhoReal(uuid(41)), 20);
    } finally { await limpar(); }
  });

  test(`contrato ${nome}: CONTROLE NEGATIVO da propria bateria: um adaptador que nao corta o envio e reprovado`, async () => {
    const { armazenamento: real, limpar } = await criar();
    try {
      // adaptador defeituoso proposital: aceita qualquer tamanho
      const ruim: ArmazenamentoObjetos = {
        reservar: (c, n) => real.reservar(c, n), ler: (c) => real.ler(c), tamanhoReal: (c) => real.tamanhoReal(c), excluir: (c) => real.excluir(c),
        async gravar(_chave, fluxo) { return { bytes: (await lerTudo(fluxo)).length, sha256: "0".repeat(64) }; },
      };
      await ruim.reservar(uuid(50), 10);
      let recusou = false;
      try { await ruim.gravar(uuid(50), fluxoDe(bytes(500))); } catch { recusou = true; }
      assert.equal(recusou, false, "o adaptador defeituoso aceita 500 bytes com reserva de 10: a bateria acima o reprovaria");
    } finally { await limpar(); }
  });
}
