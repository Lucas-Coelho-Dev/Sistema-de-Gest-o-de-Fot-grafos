// Comando da semente: npm run semente  (ou: node src/adaptadores/local/semente.ts)
// Banco padrao: app/.dados/banco (ignorado pelo Git). Outro caminho: variavel SEMENTE_BANCO.
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { BancoPGlite } from "./banco-pglite.ts";
import { lerMigracoes } from "./migracoes-arquivos.ts";
import { EMAIL_SEMENTE_A, EMAIL_SEMENTE_B, SENHA_SEMENTE_A, SENHA_SEMENTE_B, semear } from "../../nucleo/semente.ts";
import { partesSaoPaulo } from "../../nucleo/fuso.ts";

if (import.meta.main) {
  const raiz = join(import.meta.dirname, "..", "..", "..");
  const caminho = process.env.SEMENTE_BANCO ? resolve(process.env.SEMENTE_BANCO) : join(raiz, ".dados", "banco");
  mkdirSync(dirname(caminho), { recursive: true });
  const banco = await BancoPGlite.abrir(caminho);
  try {
    await banco.migrar(lerMigracoes());
    const r = await semear(banco, partesSaoPaulo(new Date()).data);
    if (r.tipo === "recusada") {
      console.error(`SEMENTE RECUSADA: ${r.motivo}`);
      process.exitCode = 1;
    } else {
      const c = r.contagens;
      console.log(r.tipo === "ja_semeado" ? "Banco ja tem a semente; nada foi alterado." : "Semente criada (somente dados FICTICIOS).");
      console.log(`Banco: ${caminho}`);
      console.log(`Estudios ficticios: ${c.estudios} | usuarios: ${c.usuarios}`);
      console.log(`Clientes no estudio A: ${c.clientes_a} | no estudio B: ${c.clientes_b}`);
      console.log(`Ensaios no estudio A: ${c.ensaios_a} | no estudio B: ${c.ensaios_b}`);
      console.log(`Registros marcados como ficticios: ${c.ficticios} | NAO marcados: ${c.nao_ficticios}`);
      console.log(`Entrar (npm start, http://127.0.0.1:4320): ${EMAIL_SEMENTE_A} / ${SENHA_SEMENTE_A} (estudio A); ${EMAIL_SEMENTE_B} / ${SENHA_SEMENTE_B} (estudio B)`);
    }
  } finally {
    await banco.fechar();
  }
}
