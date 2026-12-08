// Le migracoes numeradas (0001_nome.sql) de uma pasta.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Migracao } from "../../nucleo/banco.ts";

export const PASTA_MIGRACOES = join(import.meta.dirname, "..", "..", "..", "migracoes");

export function lerMigracoes(pasta: string = PASTA_MIGRACOES): Migracao[] {
  return readdirSync(pasta)
    .filter((n) => n.endsWith(".sql"))
    .sort()
    .map((n) => {
      const m = /^(\d{4})_([a-z0-9_]+)\.sql$/.exec(n);
      if (!m) throw new Error(`Nome de migracao invalido: ${n} (use 0001_nome.sql)`);
      return { versao: Number(m[1]), nome: m[2], sql: readFileSync(join(pasta, n), "utf8") };
    });
}
