// Comando manual da expiracao (G13): node src/adaptadores/local/expirar.ts [--real] [--lote N] [--orfaos]
// PADRAO = SIMULACAO: so relata o que apagaria. "--real" apaga de verdade. PARE O SERVIDOR antes (o banco local aceita um processo por vez).
// "--real" tem TRAVA TECNICA (trava-real.ts): so roda se todo estudio do banco for ficticio (semente). Dado real: recusado, sem variavel para contornar.
// "--orfaos": em vez da expiracao, varre arquivos orfaos (objetos ja excluidos no banco cujo arquivo sobrou); simulacao por padrao, apaga com --real.
// PASTA_DADOS (opcional) troca a pasta .dados (usada pelos testes).
import { join, resolve } from "node:path";
import { BancoPGlite } from "./banco-pglite.ts";
import { lerMigracoes } from "./migracoes-arquivos.ts";
import { ArmazenamentoPasta } from "./armazenamento-pasta.ts";
import { executarExpiracoes } from "../../nucleo/expiracao.ts";
import { resumoRelatorio } from "./expiracao-temporizador.ts";
import { resumoOrfaos, varrerOrfaos } from "../../nucleo/orfaos.ts";
import { ErroDadosReais, exigirBancoFicticio } from "./trava-real.ts";

if (import.meta.main) {
  const args = process.argv.slice(2);
  const real = args.includes("--real");
  const i = args.indexOf("--lote");
  const tamanhoLote = i >= 0 ? Number(args[i + 1]) : 50;
  const raiz = join(import.meta.dirname, "..", "..", "..");
  const dados = process.env.PASTA_DADOS ? resolve(process.env.PASTA_DADOS) : join(raiz, ".dados");
  const banco = await BancoPGlite.abrir(join(dados, "banco"));
  let codigo = 0;
  try {
    await banco.migrar(lerMigracoes());
    if (real) await exigirBancoFicticio(banco);
    const armazenamento = new ArmazenamentoPasta(join(dados, "objetos"));
    if (args.includes("--orfaos")) {
      console.log(resumoOrfaos(await varrerOrfaos(banco, armazenamento, { modo: real ? "real" : "simulacao" })));
    } else {
      const r = await executarExpiracoes(banco, armazenamento, new Date(), { modo: real ? "real" : "simulacao", tamanhoLote });
      console.log(resumoRelatorio(r));
      for (const g of r.galerias) console.log(`  galeria ${g.galeriaId}: ${g.alta} alta(s), ${g.previas} previa(s)/miniatura(s), ${g.bytes} bytes`);
    }
  } catch (e) {
    if (e instanceof ErroDadosReais) { console.error(e.message); codigo = 2; } else { console.error(`Falhou: ${(e as Error).message}`); codigo = 1; }
  } finally { await banco.fechar(); }
  process.exitCode = codigo;
}
