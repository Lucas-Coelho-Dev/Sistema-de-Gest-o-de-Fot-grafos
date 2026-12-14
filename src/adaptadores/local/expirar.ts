// Comando manual da expiracao (G13): node src/adaptadores/local/expirar.ts [--real] [--lote N]
// PADRAO = SIMULACAO: so relata o que apagaria. "--real" apaga de verdade. PARE O SERVIDOR antes (o banco local aceita um processo por vez).
// Nunca use --real em dados reais antes de TSK-0036, TSK-0037 e da confirmacao do fundador (README).
import { join } from "node:path";
import { BancoPGlite } from "./banco-pglite.ts";
import { lerMigracoes } from "./migracoes-arquivos.ts";
import { ArmazenamentoPasta } from "./armazenamento-pasta.ts";
import { executarExpiracoes } from "../../nucleo/expiracao.ts";
import { resumoRelatorio } from "./expiracao-temporizador.ts";

if (import.meta.main) {
  const args = process.argv.slice(2);
  const real = args.includes("--real");
  const i = args.indexOf("--lote");
  const tamanhoLote = i >= 0 ? Number(args[i + 1]) : 50;
  const raiz = join(import.meta.dirname, "..", "..", "..");
  const banco = await BancoPGlite.abrir(join(raiz, ".dados", "banco"));
  try {
    await banco.migrar(lerMigracoes());
    const r = await executarExpiracoes(banco, new ArmazenamentoPasta(join(raiz, ".dados", "objetos")), new Date(), { modo: real ? "real" : "simulacao", tamanhoLote });
    console.log(resumoRelatorio(r));
    for (const g of r.galerias) console.log(`  galeria ${g.galeriaId}: ${g.alta} alta(s), ${g.previas} previa(s)/miniatura(s), ${g.bytes} bytes`);
  } finally { await banco.fechar(); }
}
