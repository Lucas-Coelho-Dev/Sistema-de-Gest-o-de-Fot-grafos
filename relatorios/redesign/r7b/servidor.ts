// Servidor so para as capturas da TSK-0050: banco TEMPORARIO com semente ficticia, 127.0.0.1, porta em PORTA (nunca 4320).
// Uso: PORTA=4332 node relatorios/redesign/r7b/servidor.ts
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BancoPGlite } from "../../../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../../../src/adaptadores/local/migracoes-arquivos.ts";
import { iniciarServidor } from "../../../src/adaptadores/local/servidor.ts";
import { semear } from "../../../src/nucleo/semente.ts";
import { partesSaoPaulo } from "../../../src/nucleo/fuso.ts";

const porta = Number(process.env.PORTA);
if (!Number.isInteger(porta) || porta === 4320) { console.error("defina PORTA (diferente de 4320)"); process.exit(1); }
const pasta = join(tmpdir(), `r7b-capturas-${porta}`);
rmSync(pasta, { recursive: true, force: true });
mkdirSync(pasta, { recursive: true });
const banco = await BancoPGlite.abrir(join(pasta, "banco"));
await banco.migrar(lerMigracoes());
const r = await semear(banco, partesSaoPaulo(new Date()).data);
if (r.tipo === "recusada") { console.error(`semente recusada: ${r.motivo}`); process.exit(1); }
const servidor = await iniciarServidor(porta, { banco, whatsappContato: "551100000000" }); // numero CLARAMENTE ficticio
console.log(`capturas em http://127.0.0.1:${porta}`);
const encerrar = async () => { servidor.close(); try { await banco.fechar(); } catch { /* ignora */ } try { rmSync(pasta, { recursive: true, force: true }); } catch { /* ignora */ } process.exit(0); };
process.on("SIGINT", encerrar);
process.on("SIGTERM", encerrar);
