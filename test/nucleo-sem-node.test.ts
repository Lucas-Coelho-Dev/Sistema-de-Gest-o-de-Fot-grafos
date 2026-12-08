import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const padrao = /(from\s+|import\s*\(?\s*|require\s*\(\s*)["']node:|["']node:[a-z]/;

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? arquivos(p) : [p];
  });
}

test("nucleo sem node:", () => {
  const lista = arquivos(join(import.meta.dirname, "..", "src", "nucleo")).filter((f) => /\.(ts|js)$/.test(f));
  assert.ok(lista.length > 0, "nenhum arquivo encontrado no nucleo");
  const ofensores = lista.filter((f) => padrao.test(readFileSync(f, "utf8")));
  assert.deepEqual(ofensores, []);
});

test("meta: o detector pega import node:", () => {
  assert.ok(padrao.test('import x from "node:fs";'));
  assert.ok(padrao.test("const x = await import('node:fs');"));
});
