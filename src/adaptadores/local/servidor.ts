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
import { iniciarTemporizadorExpiracao, lerConfigExpiracao, type ConfigExpiracao } from "./expiracao-temporizador.ts";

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
/** Depois que o servidor desiste de um envio (limite estourado), descarta no maximo este tanto do que ainda chegar, para poder responder 413. */
const LIMITE_DESCARTE = 256 * 1024 * 1024;

/**
 * Corpo de um PUT (envio de foto) como FLUXO: nada e guardado em memoria aqui; quem le conta os bytes de verdade.
 * Se o leitor cancelar (envio acima do reservado), o resto e descartado (ate LIMITE_DESCARTE) em vez de derrubar a conexao,
 * para a resposta de erro (413) chegar ao navegador.
 */
function corpoComoFluxo(req: import("node:http").IncomingMessage): { fluxo: ReadableStream<Uint8Array>; descartar(): void } {
  let cancelado = false;
  let descartado = 0;
  const fluxo = new ReadableStream<Uint8Array>({
    start(c) {
      req.on("data", (d: Buffer) => {
        if (cancelado) { descartado += d.length; if (descartado > LIMITE_DESCARTE) req.destroy(); return; }
        c.enqueue(new Uint8Array(d.buffer, d.byteOffset, d.length));
        if ((c.desiredSize ?? 1) <= 0) req.pause();
      });
      req.on("end", () => { if (!cancelado) c.close(); });
      req.on("error", (e) => { if (!cancelado) c.error(e); });
      req.on("close", () => { if (!cancelado && !req.complete) { try { c.error(new Error("conexao encerrada")); } catch { /* ja fechado */ } } });
    },
    pull() { req.resume(); },
    cancel() { cancelado = true; req.resume(); },
  });
  return { fluxo, descartar() { cancelado = true; req.resume(); } };
}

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
  /** Temporizador da expiracao (G13). Sem esta opcao NAO ha temporizador. O modo padrao de lerConfigExpiracao e SIMULACAO (so relata). */
  expiracao?: ConfigExpiracao;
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
      let pedido: Request;
      let descartar: () => void = () => {};
      if (req.method === "PUT") {
        // envio de foto: corpo em FLUXO (a rota confere assinatura, tamanho e bytes de verdade); os demais metodos ficam em 16 KB
        const c = corpoComoFluxo(req);
        descartar = c.descartar;
        pedido = new Request(url, { method: "PUT", headers, body: c.fluxo, duplex: "half" } as RequestInit);
      } else {
        const corpo = comCorpo ? await lerCorpo(req) : undefined;
        pedido = new Request(url, { method: req.method, headers, body: corpo && corpo.length > 0 ? corpo : undefined });
      }
      const resp = await manipulador(pedido);
      if (req.method === "PUT" && !req.complete) {
        // a rota respondeu sem ler tudo (recusa/corte): descarta o resto do envio (corpoComoFluxo ja limita o descarte) para a resposta
        // de erro chegar ao navegador em vez de uma conexao derrubada com o envio em andamento
        descartar();
        await new Promise<void>((fim) => { req.once("end", fim); req.once("close", fim); setTimeout(fim, 30_000).unref(); });
      }
      // Varios Set-Cookie (sessao + aparelho da cliente, G11) precisam sair como CABECALHOS SEPARADOS: Object.fromEntries manteria so o ultimo.
      const cabecalhos: Record<string, string | string[]> = {};
      for (const [nome, valor] of resp.headers) if (nome !== "set-cookie") cabecalhos[nome] = valor;
      const cookies = resp.headers.getSetCookie();
      if (cookies.length > 0) cabecalhos["set-cookie"] = cookies;
      res.writeHead(resp.status, cabecalhos);
      res.end(Buffer.from(await resp.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
      res.end("Requisicao invalida.");
    }
  });
  if (opcoes.expiracao && opcoes.banco && arquivos) {
    const parar = iniciarTemporizadorExpiracao(opcoes.banco, arquivos.armazenamento, opcoes.expiracao, { agora: opcoes.agora });
    servidor.once("close", parar);
  }
  servidor.on("clientError", (_e, socket) => { if (socket.writable) socket.end("HTTP/1.1 400 Bad Request" + String.fromCharCode(13, 10, 13, 10)); });
  return new Promise((resolve, reject) => {
    servidor.once("error", reject);
    // Regra inviolavel: SOMENTE 127.0.0.1, nunca 0.0.0.0.
    servidor.listen(porta, HOST_PADRAO, () => resolve(servidor));
  });
}

if (import.meta.main) {
  const porta = lerPorta(process.env.PORTA);
  const provas = process.env.PROVAS === "1";
  // Configuracao da expiracao PRIMEIRO (TSK-0072 item 1): variavel invalida = erro e saida, sem abrir o banco, sem criar a pasta de dados, sem gerar chave.
  let expiracao: ConfigExpiracao;
  try { expiracao = lerConfigExpiracao(process.env); } catch (e) { console.error(`SERVIDOR NAO INICIADO: ${(e as Error).message}`); process.exit(1); }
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
  // PASTA_DADOS (opcional) troca a pasta de dados (usada pelos testes). A configuracao da expiracao ja foi validada la em cima, antes de tocar no banco.
  const { mkdirSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const { BancoPGlite } = await import("./banco-pglite.ts");
  const { lerMigracoes } = await import("./migracoes-arquivos.ts");
  const { exigirBancoFicticio } = await import("./trava-real.ts");
  const pasta = process.env.PASTA_DADOS ? resolve(process.env.PASTA_DADOS) : join(import.meta.dirname, "..", "..", "..", ".dados");
  mkdirSync(pasta, { recursive: true });
  const banco = await BancoPGlite.abrir(join(pasta, "banco"));
  try {
    await banco.migrar(lerMigracoes());
    // trava tecnica (TSK-0072 item 5): exclusao real so em banco com dados ficticios
    if (expiracao.modo === "real") await exigirBancoFicticio(banco);
  } catch (e) {
    console.error(`SERVIDOR NAO INICIADO: ${(e as Error).message}`);
    await banco.fechar().catch(() => {});
    process.exit(1);
  }
  await iniciarServidor(porta, { provas, banco, whatsappContato: contatoValido(process.env.WHATSAPP_CONTATO), arquivosChave, expiracao, pastaObjetos: process.env.PASTA_DADOS ? join(pasta, "objetos") : undefined });
  console.log(expiracao.modo === "real"
    ? "ATENCAO: EXPIRACAO_MODO=real: arquivos vencidos serao APAGADOS de verdade. Use so com dados ficticios."
    : `Expiracao em modo SIMULACAO (nada e apagado): so relata a cada ${expiracao.intervaloMin} min o que apagaria.`);
  if (provas) console.log("ATENCAO: rotas de prova ativas (PROVAS=1): /provas/p0b");
  console.log(`Servidor em http://${HOST_PADRAO}:${porta}`);
}
