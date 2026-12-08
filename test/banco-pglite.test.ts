import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { contratoBanco } from "./contrato-banco.ts";

contratoBanco("PGlite", () => BancoPGlite.abrir());

test("migracoes reais da pasta migracoes/ aplicam e sao idempotentes", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    const lista = lerMigracoes();
    assert.ok(lista.length >= 1 && lista[0].versao === 1);
    assert.deepEqual((await banco.migrar(lista)).aplicadas, lista.map((m) => m.versao));
    assert.deepEqual((await banco.migrar(lista)).aplicadas, []);
    const u = await banco.comEstudio("X", async (tx) => (await tx.consultar<{ u: string }>("select current_user as u"))[0].u);
    assert.equal(u, "app_rls");
  } finally { await banco.fechar(); }
});

test("persistencia em disco: dados e migracoes sobrevivem a reabertura", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pglite-"));
  const caminho = join(dir, "banco");
  try {
    const lista = lerMigracoes();
    let banco = await BancoPGlite.abrir(caminho);
    await banco.migrar(lista);
    await banco.fechar();
    banco = await BancoPGlite.abrir(caminho);
    assert.deepEqual((await banco.migrar(lista)).aplicadas, []);
    await banco.fechar();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
