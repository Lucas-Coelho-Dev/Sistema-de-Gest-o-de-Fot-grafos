// Ajuda de teste (nao e teste): aplicacao completa em memoria com 2 estudios ficticios e login por HTTP.
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { Autenticacao } from "../src/nucleo/autenticacao.ts";
import { criarManipulador } from "../src/nucleo/manipulador.ts";
import { ArmazenamentoMemoria } from "../src/nucleo/armazenamento-memoria.ts";
import { ChavesLinks } from "../src/nucleo/links-assinados.ts";
import type { Banco, ExecutorSql } from "../src/nucleo/banco.ts";
import type { ParametrosCliente } from "../src/nucleo/galeria-cliente.ts";

export const PORTA = 4320;
export const ORIGEM = `http://127.0.0.1:${PORTA}`;
export const SENHA_A = "Senha-Ficticia-A-123";
export const SENHA_B = "Senha-Ficticia-B-456";

export interface OpcoesApp {
  agora?: () => Date;
  /** Se informado, recebe TODO comando SQL que o codigo de dados executa (comEstudio/comGaleria/semEstudio): prova do que uma rota consulta. */
  espiarSql?: string[];
  galeriaCliente?: Partial<ParametrosCliente>;
}

/** Envolve o banco para registrar os comandos SQL que as rotas executam (so para teste). */
export function espiarBanco(banco: Banco, log: string[]): Banco {
  const envolver = (tx: ExecutorSql): ExecutorSql => ({
    consultar: (sql, p) => { log.push(sql); return tx.consultar(sql, p); },
    executar: (sql, p) => { log.push(sql); return tx.executar(sql, p); },
  });
  return {
    comEstudio: (e, fn) => banco.comEstudio(e, (tx) => fn(envolver(tx))),
    comGaleria: (e, g, fn) => banco.comGaleria(e, g, (tx) => fn(envolver(tx))),
    semEstudio: (fn) => banco.semEstudio((tx) => fn(envolver(tx))),
    migrar: (m) => banco.migrar(m),
    fechar: () => banco.fechar(),
  };
}

export async function montarApp(opcoes: OpcoesApp = {}) {
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  const auth = new Autenticacao(banco, { iteracoes: 1000 });
  const estudioA = await auth.criarEstudio("Estudio Ficticio A");
  const estudioB = await auth.criarEstudio("Estudio Ficticio B");
  const usuarioA = await auth.criarUsuario(estudioA, { email: "ana.teste@exemplo.test", nome: "Ana Teste", senha: SENHA_A });
  const usuarioB = await auth.criarUsuario(estudioB, { email: "bia.teste@exemplo.test", nome: "Bia Teste", senha: SENHA_B });
  // armazenamento em MEMORIA e chave FICTICIA: a galeria (G03-G06) e a rota /arquivos funcionam nos testes sem disco
  const armazenamento = new ArmazenamentoMemoria();
  const chaves = await ChavesLinks.derivar(new Uint8Array(32).map((_, i) => (i * 5 + 9) & 255));
  const manipulador = criarManipulador({
    porta: PORTA, autenticacao: auth, banco: opcoes.espiarSql ? espiarBanco(banco, opcoes.espiarSql) : banco,
    arquivos: { armazenamento, chaves, agora: opcoes.agora }, galeriaCliente: opcoes.galeriaCliente,
  });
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
  type OpcoesCru = { metodo?: string; cookie?: string; corpo?: BodyInit | null; tipo?: string; origin?: string | null; cabecalhos?: Record<string, string> };
  /** Pedido com corpo cru (JSON, imagem, fluxo). POST/PUT levam a origem correta por padrao. */
  const pedirCru = (caminho: string, o: OpcoesCru = {}) => {
    const headers: Record<string, string> = { host: `127.0.0.1:${PORTA}`, ...(o.cabecalhos ?? {}) };
    const metodo = o.metodo ?? "GET";
    const origin = o.origin === undefined ? (metodo === "GET" ? null : ORIGEM) : o.origin;
    if (origin) headers.origin = origin;
    if (o.cookie) headers.cookie = o.cookie;
    if (o.tipo) headers["content-type"] = o.tipo;
    const init: RequestInit & { duplex?: string } = { method: metodo, headers, body: o.corpo ?? undefined };
    if (o.corpo instanceof ReadableStream) init.duplex = "half";
    return manipulador(new Request(`${ORIGEM}${caminho}`, init));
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
  return { banco, auth, estudioA, estudioB, usuarioA, usuarioB, pedir, pedirCru, cookieA, cookieB, priv, armazenamento, chaves };
}
