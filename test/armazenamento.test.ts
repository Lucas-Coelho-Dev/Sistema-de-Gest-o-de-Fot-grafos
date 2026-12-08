// G02 (TSK-0054): a bateria de contrato roda nos DOIS adaptadores (memoria e pasta local); testes especificos da pasta local.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, existsSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { ArmazenamentoMemoria } from "../src/nucleo/armazenamento-memoria.ts";
import { ArmazenamentoPasta } from "../src/adaptadores/local/armazenamento-pasta.ts";
import { ErroArmazenamento } from "../src/nucleo/armazenamento.ts";
import { CHAVES_HOSTIS, contratoArmazenamento, fluxoDe, fluxoInfinito, uuid } from "./contrato-armazenamento.ts";

contratoArmazenamento("memoria", async () => ({ armazenamento: new ArmazenamentoMemoria(), limpar: async () => {} }));

function arquivosEm(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? arquivosEm(join(dir, d.name)) : [join(dir, d.name)]));
}

contratoArmazenamento("pasta local", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "objetos-"));
  return {
    armazenamento: new ArmazenamentoPasta(raiz),
    limpar: async () => { rmSync(raiz, { recursive: true, force: true }); },
    contar: async () => arquivosEm(raiz).length,
  };
});

test("pasta local: arquivo gravado fica DENTRO da raiz, com nome derivado so da chave (UUID); sem sobras temporarias", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "objetos-"));
  try {
    const a = new ArmazenamentoPasta(raiz);
    await a.reservar(uuid(1), 100);
    await a.gravar(uuid(1), fluxoDe(new Uint8Array(10)));
    const lista = arquivosEm(raiz);
    assert.equal(lista.length, 1);
    assert.ok(resolve(lista[0]).startsWith(resolve(raiz) + sep));
    assert.ok(lista[0].includes(uuid(1)));
    assert.equal(statSync(lista[0]).size, 10);
    assert.deepEqual(lista.filter((f) => /\.tmp|\.part/.test(f)), []);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("pasta local: caminhoDe() so aceita UUID estrito e SEMPRE fica dentro da raiz (path.resolve + checagem de prefixo)", () => {
  const raiz = mkdtempSync(join(tmpdir(), "objetos-"));
  try {
    const a = new ArmazenamentoPasta(raiz);
    const dentro = a.caminhoDe(uuid(7));
    assert.ok(resolve(dentro).startsWith(resolve(raiz) + sep));
    for (const ruim of CHAVES_HOSTIS) assert.throws(() => a.caminhoDe(ruim), (e: unknown) => e instanceof ErroArmazenamento && e.codigo === "chave_invalida", JSON.stringify(ruim).slice(0, 50));
    // raiz relativa/estranha e recusada na construcao
    assert.throws(() => new ArmazenamentoPasta(""), /raiz/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("pasta local: corte do envio nao deixa arquivo temporario e nao mexe em outros objetos", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "objetos-"));
  try {
    const a = new ArmazenamentoPasta(raiz);
    await a.reservar(uuid(1), 100); await a.gravar(uuid(1), fluxoDe(new Uint8Array(50).fill(3)));
    await a.reservar(uuid(2), 100);
    const { fluxo, estado } = fluxoInfinito(1024);
    await assert.rejects(a.gravar(uuid(2), fluxo), (e: unknown) => e instanceof ErroArmazenamento && e.codigo === "limite_excedido");
    assert.equal(estado.cancelado, true);
    assert.equal(arquivosEm(raiz).length, 1, "so o objeto 1 existe");
    assert.equal(await a.tamanhoReal(uuid(1)), 50);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("pasta local: arquivos alheios na raiz (ex.: pasta .dados vizinha) nao sao alcancaveis por chave", async () => {
  const base = mkdtempSync(join(tmpdir(), "dados-"));
  try {
    mkdirSync(join(base, "objetos"));
    writeFileSync(join(base, "banco-secreto.txt"), "segredo");
    writeFileSync(join(base, "objetos", "x.txt"), "segredo2");
    const a = new ArmazenamentoPasta(join(base, "objetos"));
    for (const ruim of ["../banco-secreto.txt", "..\\banco-secreto.txt", "x.txt", "../objetos/x.txt", `..\\${uuid(1)}`]) {
      await assert.rejects(a.ler(ruim), (e: unknown) => e instanceof ErroArmazenamento && e.codigo === "chave_invalida");
    }
  } finally { rmSync(base, { recursive: true, force: true }); }
});
