// Adaptador local: converte node:http para o manipulador fetch do nucleo.
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { HOST_PADRAO, lerPorta } from "../../nucleo/config.ts";
import { criarManipulador } from "../../nucleo/manipulador.ts";
import { Autenticacao, type OpcoesAuth } from "../../nucleo/autenticacao.ts";
import type { Banco } from "../../nucleo/banco.ts";
import { ChavesLinks, decodificarChave } from "../../nucleo/links-assinados.ts";
import { ArmazenamentoPasta } from "./armazenamento-pasta.ts";
import { prepararChaveArquivos } from "./chave-arquivos.ts";

/** Leitor das rotas de prova (PROVAS=1): nomes validados por regex, sem travessia de caminho. */
export function leitorProvas(raiz: string = join(import.meta.dirname, "..", "..", "..")) {
  return {
    async ler(recurso: string): Promise<Uint8Array | null> {
      const m = /^(imagens|js)\/([A-Za-z0-9.-]+)$/.exec(recurso);
      if (!m) return null;
      let arq: string;
      if (m[1] === "imagens" && /^\d{3}$/.test(m[2])) arq = join(raiz, ".dados", "imagens-sinteticas", `sintetica-${m[2]}.jpg`);
      else if (m[1] === "js" && /^p0b-(pagina|proc|worker)\.js$/.test(m[2])) arq = join(raiz, "provas", "p0b", m[2]);
      else return null;
      try { return await readFile(arq); } catch { return null; }
    },
  };
}

/** Contato do WhatsApp so com 10 a 15 digitos; qualquer outra coisa vira vazio (a landing ja revalida ao renderizar). */
export function contatoValido(valor: string | undefined): string {
  return typeof valor === "string" && /^\d{10,15}$/.test(valor) ? valor : "";
}

const LIMITE_CORPO = 16 * 1024;

function lerCorpo(req: import("node:http").IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const partes: Buffer[] = [];
    let total = 0;
    req.on("data", (d: Buffer) => {
      total += d.length;
      if (total > LIMITE_CORPO) { reject(new Error("corpo grande demais")); req.destroy(); return; }
      partes.push(d);
    });
    req.on("end", () => resolve(Buffer.concat(partes)));
    req.on("error", reject);
  });
}

export interface OpcoesServidor {
  provas?: boolean; banco?: Banco; auth?: Partial<OpcoesAuth>; agora?: () => Date; whatsappContato?: string;
  /** Chave dos links de arquivo (base64, >= 32 bytes). OBRIGATORIA: sem ela (ou com menos de 32 bytes) o servidor NAO inicia. */
  arquivosChave?: string;
  /** Pasta dos objetos (fotos). Padrao: app/.dados/objetos (fora do Git; nunca servida por URL). */
  pastaObjetos?: string;
}

export const PASTA_OBJETOS_PADRAO = join(import.meta.dirname, "..", "..", "..", ".dados", "objetos");

export async function iniciarServidor(porta: number, opcoes: OpcoesServidor = {}): Promise<Server> {
  // Falha FECHADA antes de abrir porta: a chave dos links de arquivo e obrigatoria (ErroChave se ausente/curta/invalida).
  const chaves = await ChavesLinks.derivar(decodificarChave(opcoes.arquivosChave));
  const autenticacao = opcoes.banco ? new Autenticacao(opcoes.banco, opcoes.auth, opcoes.agora) : undefined;
  const arquivos = opcoes.banco ? { armazenamento: new ArmazenamentoPasta(opcoes.pastaObjetos ?? PASTA_OBJETOS_PADRAO), chaves, agora: opcoes.agora } : undefined;
  const manipulador = criarManipulador({ porta, provas: opcoes.provas ? leitorProvas() : undefined, autenticacao, banco: opcoes.banco, whatsappContato: opcoes.whatsappContato, arquivos });
  const servidor = createServer(async (req, res) => {
    try {
      const url = `http://${req.headers.host ?? "invalido"}${req.url ?? "/"}`;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === "string") headers.set(k, v);
      }
      const comCorpo = req.method !== "GET" && req.method !== "HEAD";
      const corpo = comCorpo ? await lerCorpo(req) : undefined;
      const resp = await manipulador(new Request(url, { method: req.method, headers, body: corpo && corpo.length > 0 ? corpo : undefined }));
      res.writeHead(resp.status, Object.fromEntries(resp.headers));
      res.end(Buffer.from(await resp.arrayBuffer()));
    } catch {
      res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
      res.end("Requisicao invalida.");
    }
  });
  return new Promise((resolve, reject) => {
    servidor.once("error", reject);
    // Regra inviolavel: SOMENTE 127.0.0.1, nunca 0.0.0.0.
    servidor.listen(porta, HOST_PADRAO, () => resolve(servidor));
  });
}

if (import.meta.main) {
  const porta = lerPorta(process.env.PORTA);
  const provas = process.env.PROVAS === "1";
  // Chave dos links de arquivo ANTES de abrir o banco ou a porta: ausente = gerada na primeira execucao (arquivo de ambiente local,
  // ignorado pelo Git); presente porem curta ou invalida = erro e saida (nunca e trocada em silencio).
  let arquivosChave: string;
  try {
    const r = prepararChaveArquivos({ env: process.env, pastaApp: join(import.meta.dirname, "..", "..", "..") });
    arquivosChave = r.chave;
    if (r.origem === "gerada") console.log("Chave dos links de arquivo criada no arquivo .env local (primeira execucao). Ela nao e mostrada aqui e o arquivo nao vai para o Git.");
  } catch (e) {
    console.error(`SERVIDOR NAO INICIADO: ${(e as Error).message}\nA chave dos links de arquivo precisa ter pelo menos 32 bytes em base64 (veja o README, secao "Chave dos links de arquivo").`);
    process.exit(1);
  }
  // Banco local persistente em .dados/banco (fora do Git). Sem usuarios ate a semente (F1-E1-19).
  const { mkdirSync } = await import("node:fs");
  const { BancoPGlite } = await import("./banco-pglite.ts");
  const { lerMigracoes } = await import("./migracoes-arquivos.ts");
  const pasta = join(import.meta.dirname, "..", "..", "..", ".dados");
  mkdirSync(pasta, { recursive: true });
  const banco = await BancoPGlite.abrir(join(pasta, "banco"));
  await banco.migrar(lerMigracoes());
  await iniciarServidor(porta, { provas, banco, whatsappContato: contatoValido(process.env.WHATSAPP_CONTATO), arquivosChave });
  if (provas) console.log("ATENCAO: rotas de prova ativas (PROVAS=1): /provas/p0b");
  console.log(`Servidor em http://${HOST_PADRAO}:${porta}`);
}
