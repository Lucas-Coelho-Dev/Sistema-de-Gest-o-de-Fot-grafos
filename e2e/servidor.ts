// Servidor para a suite e2e (TSK-0045): banco TEMPORARIO + semente ficticia, so em 127.0.0.1, porta propria.
// Nunca toca em .dados/ (banco do fundador). O banco temporario e apagado ao encerrar.
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { iniciarServidor } from "../src/adaptadores/local/servidor.ts";
import { semear } from "../src/nucleo/semente.ts";
import { partesSaoPaulo } from "../src/nucleo/fuso.ts";

import { PASTA_BANCO_E2E as pasta, PASTA_OBJETOS_E2E as pastaObjetos, PORTA_E2E } from "./servidor-config.ts";
rmSync(pasta, { recursive: true, force: true });
rmSync(pastaObjetos, { recursive: true, force: true });
mkdirSync(pasta, { recursive: true });
const banco = await BancoPGlite.abrir(join(pasta, "banco"));
await banco.migrar(lerMigracoes());
const r = await semear(banco, partesSaoPaulo(new Date()).data);
if (r.tipo === "recusada") { console.error(`semente recusada: ${r.motivo}`); process.exit(1); }
// numero CLARAMENTE ficticio, so para a landing exibir os botoes
const servidor = await iniciarServidor(PORTA_E2E, { banco, whatsappContato: "551100000000", arquivosChave: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))), pastaObjetos });
console.log(`E2E em http://127.0.0.1:${PORTA_E2E}`);
const encerrar = async () => {
  servidor.close();
  try { await banco.fechar(); } catch { /* ignora */ }
  try { rmSync(pasta, { recursive: true, force: true }); } catch { /* ignora */ }
  try { rmSync(pastaObjetos, { recursive: true, force: true }); } catch { /* ignora */ }
  process.exit(0);
};
process.on("SIGINT", encerrar);
process.on("SIGTERM", encerrar);
