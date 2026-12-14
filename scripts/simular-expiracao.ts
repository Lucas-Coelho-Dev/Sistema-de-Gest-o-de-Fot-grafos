// Simulacao da expiracao com RELOGIO ADIANTADO (G16, roteiro de aceite). SO RELATA: nunca apaga nada.
// Este comando nao tem opcao "--real" e roda sempre em modo "simulacao" (executarExpiracoes recebe a data simulada e modo "simulacao").
// PARE O SERVIDOR antes (o banco local aceita um processo por vez).
// Uso (na pasta app/):  node scripts/simular-expiracao.ts --dias 100
//   --dias N : adianta o relogio em N dias a partir de hoje (padrao 0 = hoje).
// PASTA_DADOS (opcional) aponta outra pasta de dados (como no servidor); sem ela usa .dados/ desta pasta.
import { join, resolve } from "node:path";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { ArmazenamentoPasta } from "../src/adaptadores/local/armazenamento-pasta.ts";
import { executarExpiracoes } from "../src/nucleo/expiracao.ts";
import { resumoRelatorio } from "../src/adaptadores/local/expiracao-temporizador.ts";

const args = process.argv.slice(2);
if (args.includes("--real")) { console.error("Este comando e so de simulacao: nao aceita --real. Nada foi feito."); process.exit(2); }
const i = args.indexOf("--dias");
const dias = i >= 0 ? Number(args[i + 1]) : 0;
if (!Number.isFinite(dias) || dias < 0 || dias > 3650) { console.error("--dias precisa ser um numero entre 0 e 3650."); process.exit(2); }
const raiz = join(import.meta.dirname, "..");
const dados = process.env.PASTA_DADOS ? resolve(process.env.PASTA_DADOS) : join(raiz, ".dados");
const agora = new Date(Date.now() + dias * 86_400_000);
const banco = await BancoPGlite.abrir(join(dados, "banco"));
let codigo = 0;
try {
  await banco.migrar(lerMigracoes());
  const armazenamento = new ArmazenamentoPasta(join(dados, "objetos"));
  console.log(`SIMULACAO (nada e apagado). Relogio simulado: ${agora.toISOString().slice(0, 10)} (hoje + ${dias} dia(s)).`);
  const r = await executarExpiracoes(banco, armazenamento, agora, { modo: "simulacao" });
  console.log(resumoRelatorio(r));
  for (const g of r.galerias) console.log(`  galeria ${g.galeriaId}: ${g.alta} foto(s) em alta, ${g.previas} previa(s)/miniatura(s), ${g.bytes} bytes`);
} catch (e) { console.error(`Falhou: ${(e as Error).message}`); codigo = 1; } finally { await banco.fechar(); }
process.exitCode = codigo;
