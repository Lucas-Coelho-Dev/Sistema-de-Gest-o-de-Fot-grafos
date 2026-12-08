// Ajuda de teste (nao e teste): aplicacao completa em memoria com 2 estudios ficticios e login por HTTP.
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { Autenticacao } from "../src/nucleo/autenticacao.ts";
import { criarManipulador } from "../src/nucleo/manipulador.ts";

export const PORTA = 4320;
export const ORIGEM = `http://127.0.0.1:${PORTA}`;
export const SENHA_A = "Senha-Ficticia-A-123";
export const SENHA_B = "Senha-Ficticia-B-456";

export async function montarApp() {
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  const auth = new Autenticacao(banco, { iteracoes: 1000 });
  const estudioA = await auth.criarEstudio("Estudio Ficticio A");
  const estudioB = await auth.criarEstudio("Estudio Ficticio B");
  const usuarioA = await auth.criarUsuario(estudioA, { email: "ana.teste@exemplo.test", nome: "Ana Teste", senha: SENHA_A });
  const usuarioB = await auth.criarUsuario(estudioB, { email: "bia.teste@exemplo.test", nome: "Bia Teste", senha: SENHA_B });
  const manipulador = criarManipulador({ porta: PORTA, autenticacao: auth, banco });
  type Opcoes = { metodo?: string; cookie?: string; campos?: Record<string, string>; origin?: string | null; tipo?: string };
  const pedir = (caminho: string, o: Opcoes = {}) => {
    const headers: Record<string, string> = { host: `127.0.0.1:${PORTA}` };
    const origin = o.origin === undefined ? (o.metodo === "POST" ? ORIGEM : null) : o.origin;
    if (origin) headers.origin = origin;
    if (o.cookie) headers.cookie = o.cookie;
    let corpo: string | undefined;
    if (o.campos) { corpo = new URLSearchParams(o.campos).toString(); headers["content-type"] = o.tipo ?? "application/x-www-form-urlencoded"; }
    return manipulador(new Request(`${ORIGEM}${caminho}`, { method: o.metodo ?? "GET", headers, body: corpo }));
  };
  const entrar = async (email: string, senha: string): Promise<string> => {
    const r = await pedir("/entrar", { metodo: "POST", campos: { email, senha } });
    const t = /sessao=([A-Za-z0-9_-]+)/.exec(r.headers.get("set-cookie") ?? "")?.[1];
    if (!t) throw new Error("login de teste falhou");
    return `sessao=${t}`;
  };
  const cookieA = await entrar("ana.teste@exemplo.test", SENHA_A);
  const cookieB = await entrar("bia.teste@exemplo.test", SENHA_B);
  const priv = <T>(sql: string, p: unknown[] = []) => banco.transacaoPrivilegiada((tx) => tx.consultar<T>(sql, p));
  return { banco, auth, estudioA, estudioB, usuarioA, usuarioB, pedir, cookieA, cookieB, priv };
}
