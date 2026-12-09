// Limpeza ao final da suite: apaga o banco temporario (best effort; tambem e apagado no proximo inicio).
import { rmSync } from "node:fs";
import { PASTA_BANCO_E2E, PASTA_OBJETOS_E2E } from "./servidor-config.ts";
export default async function encerrar() {
  try { rmSync(PASTA_OBJETOS_E2E, { recursive: true, force: true }); } catch { /* best effort */ }
  try { rmSync(PASTA_BANCO_E2E, { recursive: true, force: true }); } catch { /* o servidor ainda pode estar fechando */ }
}
