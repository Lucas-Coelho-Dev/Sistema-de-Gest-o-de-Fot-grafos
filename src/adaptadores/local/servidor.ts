// Adaptador local: converte node:http para o manipulador fetch do nucleo.
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { HOST_PADRAO, lerPorta } from "../../nucleo/config.ts";
import { criarManipulador } from "../../nucleo/manipulador.ts";
import { Autenticacao, type OpcoesAuth } from "../../nucleo/autenticacao.ts";
import type { Banco } from "../../nucleo/banco.ts";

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

export function iniciarServidor(
  porta: number,
  opcoes: { provas?: boolean; banco?: Banco; auth?: Partial<OpcoesAuth>; agora?: () => Date; whatsappContato?: string } = {},
): Promise<Server> {
  const autenticacao = opcoes.banco ? new Autenticacao(opcoes.banco, opcoes.auth, opcoes.agora) : undefined;
  const manipulador = criarManipulador({ porta, provas: opcoes.provas ? leitorProvas() : undefined, autenticacao, banco: opcoes.banco, whatsappContato: opcoes.whatsappContato });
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
  // Banco local persistente em .dados/banco (fora do Git). Sem usuarios ate a semente (F1-E1-19).
  const { mkdirSync } = await import("node:fs");
  const { BancoPGlite } = await import("./banco-pglite.ts");
  const { lerMigracoes } = await import("./migracoes-arquivos.ts");
  const pasta = join(import.meta.dirname, "..", "..", "..", ".dados");
  mkdirSync(pasta, { recursive: true });
  const banco = await BancoPGlite.abrir(join(pasta, "banco"));
  await banco.migrar(lerMigracoes());
  await iniciarServidor(porta, { provas, banco, whatsappContato: contatoValido(process.env.WHATSAPP_CONTATO) });
  if (provas) console.log("ATENCAO: rotas de prova ativas (PROVAS=1): /provas/p0b");
  console.log(`Servidor em http://${HOST_PADRAO}:${porta}`);
}
