import { mkdirSync, writeFileSync } from "node:fs";
import crypto from "node:crypto";
import {
  imp, R, LINHAS, post, login, criarEnsaio, criarGaleria, enviarFoto, publicar, gerarLink, abrir, setPorta,
} from "./lib.ts";

// argumentos: porta pasta partes
const PORTA = Number(process.argv[2] ?? 4351);
setPorta(PORTA);
const PASTA = process.argv[3]!;
mkdirSync(PASTA, { recursive: true });

const { BancoPGlite } = await imp("src/adaptadores/local/banco-pglite.ts");
const { lerMigracoes } = await imp("src/adaptadores/local/migracoes-arquivos.ts");
const { iniciarServidor } = await imp("src/adaptadores/local/servidor.ts");
const SEM = await imp("src/nucleo/semente.ts");
const { partesSaoPaulo } = await imp("src/nucleo/fuso.ts");

const banco = await BancoPGlite.abrir(`${PASTA}/banco`);
await banco.migrar(lerMigracoes());
const sem = await SEM.semear(banco, partesSaoPaulo(new Date()).data);
console.log("semente:", sem.tipo);
const estado = { offsetMs: 0 };
const servidor = await iniciarServidor(PORTA, {
  banco, whatsappContato: "551100000000", pastaObjetos: `${PASTA}/objetos`,
  arquivosChave: Buffer.from(crypto.randomBytes(32)).toString("base64"), agora: () => new Date(Date.now() + estado.offsetMs),
});
const priv = <T = any>(sql: string, p: unknown[] = []): Promise<T[]> => banco.transacaoPrivilegiada((tx: any) => tx.consultar(sql, p));
/** Consulta como app_cliente com GUCs de estudio e galeria, sem a trava do executor (SET LOCAL ROLE depois dos GUCs, como o adaptador). */
async function comoCliente<T = any>(estudio: string, galeria: string, sql: string, p: unknown[] = []): Promise<{ rows?: T[]; erro?: string }> {
  try {
    const rows = await banco.transacaoPrivilegiada(async (tx: any) => {
      await tx.executar("select set_config('app.estudio_id', $1, true), set_config('app.galeria_id', $2, true)", [estudio, galeria]);
      await tx.executar("set local role app_cliente");
      return tx.consultar(sql, p);
    });
    return { rows };
  } catch (e) { return { erro: String((e as Error).message).slice(0, 200) }; }
}
async function comoApp<T = any>(estudio: string, sql: string, p: unknown[] = []): Promise<{ rows?: T[]; erro?: string }> {
  try {
    const rows = await banco.transacaoPrivilegiada(async (tx: any) => {
      await tx.executar("select set_config('app.estudio_id', $1, true)", [estudio]);
      await tx.executar("set local role app_rls");
      return tx.consultar(sql, p);
    });
    return { rows };
  } catch (e) { return { erro: String((e as Error).message).slice(0, 200) }; }
}

const cA = await login(SEM.EMAIL_SEMENTE_A, SEM.SENHA_SEMENTE_A);
const cB = await login(SEM.EMAIL_SEMENTE_B, SEM.SENHA_SEMENTE_B);
const estA = (await priv("select id from estudio where nome = 'Estudio Ficticio A'"))[0].id as string;
const estB = (await priv("select id from estudio where nome = 'Estudio Ficticio B'"))[0].id as string;

async function nova(cookie: string, nome: string, data: string, fotos: number, extra: Record<string, string> = {}, semente0 = 1) {
  const e = await criarEnsaio(cookie, nome, data);
  const galeria = await criarGaleria(cookie, e.ensaio, extra);
  const fs: any[] = [];
  for (let i = 0; i < fotos; i++) fs.push(await enviarFoto(cookie, galeria, semente0 + i, `${nome.split(" ")[0].toUpperCase()}_${String(i + 1).padStart(4, "0")}.jpg`));
  await publicar(cookie, galeria, nome);
  const link = await gerarLink(cookie, galeria);
  return { ...e, galeria, fotos: fs, link };
}
const X = await nova(cA, "Alzira Xavier", "2027-03-10", 4, {}, 10);
const Y = await nova(cA, "Yara Yamada", "2027-03-11", 3, {}, 20);
const Z = await nova(cB, "Zeferina Zago", "2027-03-12", 3, {}, 30);
const sX = await abrir(X.link); const sY = await abrir(Y.link); const sZ = await abrir(Z.link);
console.log("sessoes", sX.status, sY.status, sZ.status);
const relogarA = () => login(SEM.EMAIL_SEMENTE_A, SEM.SENHA_SEMENTE_A);
const CTX = { relogarA, X, Y, Z, estA, estB, cA, cB, sX, sY, sZ, priv, comoCliente, comoApp, banco, nova, estado, servidor, PASTA };

const partes = (process.argv[4] ?? "l,f,x").split(",");
for (const p of partes) {
  const m = await import(`./atq-${p}.ts`);
  await m.rodar(CTX);
  { const { get } = await import("./lib.ts"); const t0 = Date.now(); const r = await get("/inicio", cA); console.log(`[sessao da fotografa apos ${p}: /inicio ${r.status} ${r.headers.location ?? ""}] ${new Date().toISOString().slice(11, 19)}`); }
}
writeFileSync(`${PASTA}/resultados.json`, JSON.stringify(LINHAS, null, 1));
console.log(`\nTOTAL ${LINHAS.length}  OK ${LINHAS.filter((l) => l.ok).length}  FALHOU ${LINHAS.filter((l) => !l.ok).length}`);
servidor.close();
await banco.fechar();
process.exit(0);
