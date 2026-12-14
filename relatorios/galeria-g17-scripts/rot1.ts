// Roteiro de aceite (relatorios/galeria.md, secao 4) executado por automacao. Servidor PROPRIO (entrada real: servidor.ts), banco temporario, porta 4352.
import { createRequire } from "node:module";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import crypto from "node:crypto";
import { env } from "node:process";

export const APPDIR = "<app>";
export const ESC = "<scratchpad>/g17";
export const DADOS = process.argv[2] ?? `${ESC}/roteiro-dados-1`;
export const PORTA = Number(process.argv[3] ?? 4352);
export const BASE = `http://127.0.0.1:${PORTA}`;
export const CAP = `${ESC}/roteiro-capturas`;
const require = createRequire(`${APPDIR}/package.json`);
export const { chromium, devices } = require("playwright");

export interface Passo { id: string; resultado: "ok" | "falhou" | "manual" | "nao_executavel"; esperado: string; obtido: string; divergencia?: string }
export const PASSOS: Passo[] = [];
export async function passo(id: string, esperado: string, fn: () => Promise<{ ok: boolean; obtido: string; divergencia?: string; manual?: boolean }>) {
  try {
    const r = await fn();
    PASSOS.push({ id, resultado: r.manual ? "manual" : r.ok ? "ok" : "falhou", esperado, obtido: r.obtido, divergencia: r.divergencia });
    console.log(`${r.manual ? "MANUAL" : r.ok ? "OK    " : "FALHOU"} ${id} | ${r.obtido.slice(0, 200)}${r.divergencia ? " | DIVERGENCIA: " + r.divergencia : ""}`);
  } catch (e) { PASSOS.push({ id, resultado: "falhou", esperado, obtido: `EXCECAO: ${String((e as Error).message).split("\n")[0].slice(0, 300)}` }); console.log(`FALHOU ${id} | EXCECAO ${String((e as Error).message).split("\n")[0].slice(0, 250)}`); }
}

let servidor: ChildProcess | null = null;
const chave = crypto.randomBytes(32).toString("base64");
export function iniciarServidorReal(): Promise<void> {
  return new Promise((ok, falha) => {
    servidor = spawn("node", ["src/adaptadores/local/servidor.ts"], { cwd: APPDIR, env: { ...env, PASTA_DADOS: DADOS, PORTA: String(PORTA), ARQUIVOS_CHAVE: chave }, stdio: ["ignore", "pipe", "pipe"] });
    let saida = "";
    servidor.stdout!.on("data", (d) => { saida += d; if (/Servidor em http/.test(saida)) ok(); });
    servidor.stderr!.on("data", (d) => { saida += d; });
    servidor.on("exit", (c) => { if (!/Servidor em http/.test(saida)) falha(new Error(`servidor saiu ${c}: ${saida}`)); });
    setTimeout(() => falha(new Error("timeout servidor: " + saida)), 60000);
    (globalThis as any).__saidaServidor = () => saida;
  });
}
export async function pararServidor() {
  if (!servidor) return;
  const s = servidor; servidor = null;
  await new Promise<void>((ok) => { s.once("exit", () => ok()); s.kill(); setTimeout(ok, 8000); });
}
export function semente() {
  const r = spawnSync("node", ["src/adaptadores/local/semente.ts"], { cwd: APPDIR, env: { ...env, SEMENTE_BANCO: `${DADOS}/banco` }, encoding: "utf8" });
  return (r.stdout + r.stderr).trim();
}
export const linkDe = (txt: string) => /(http:\/\/127\.0\.0\.1:\d+\/g\/[A-Za-z0-9_-]+)/.exec(txt)?.[1] ?? "";

/** Foto sintetica (JPEG real, sem pessoas): gradiente + ruido por canvas; n define a cor. exif=true insere EXIF com GPS ficticio. */
export async function gerarFotos(browser: any, n: number, largura = 3000, altura = 2000): Promise<{ nome: string; buffer: Buffer }[]> {
  const ctx = await browser.newContext(); const pg = await ctx.newPage(); await pg.goto("about:blank");
  const out: { nome: string; buffer: Buffer }[] = [];
  for (let i = 1; i <= n; i++) {
    const b64 = await pg.evaluate(({ i, w, h }: any) => {
      const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!;
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${(i * 37) % 360},40%,70%)`); g.addColorStop(1, `hsl(${(i * 37 + 70) % 360},50%,30%)`);
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      for (let k = 0; k < 400; k++) { x.fillStyle = `rgba(${(k * 7 + i) % 255},${(k * 13) % 255},${(k * 29 + i) % 255},.25)`; x.fillRect((k * 97 * i) % w, (k * 53) % h, 60 + (k % 90), 40 + (k % 70)); }
      return c.toDataURL("image/jpeg", 0.88).split(",")[1];
    }, { i, w: largura, h: altura });
    out.push({ nome: `sintetica-${String(i).padStart(3, "0")}.jpg`, buffer: Buffer.from(b64, "base64") });
  }
  await ctx.close();
  return out;
}
/** Insere um bloco APP1 Exif com GPS ficticio logo depois do SOI. */
export function comExifGps(jpeg: Buffer): Buffer {
  const le16 = (n: number) => [n & 255, n >> 8]; const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24];
  const ent = (tag: number, tipo: number, cont: number, valor: number[]) => [...le16(tag), ...le16(tipo), ...le32(cont), ...valor];
  const tiff = [0x49, 0x49, 0x2a, 0x00, ...le32(8), ...le16(2), ...ent(0x010f, 2, 4, [0x43, 0x61, 0x6d, 0x00]), ...ent(0x8825, 4, 1, le32(38)), ...le32(0), ...le16(2), ...ent(0x0001, 2, 2, [0x53, 0x00, 0, 0]), ...ent(0x0003, 2, 2, [0x57, 0x00, 0, 0]), ...le32(0)];
  const dados = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const app1 = Buffer.from([0xff, 0xe1, ...[(dados.length + 2) >> 8, (dados.length + 2) & 255], ...dados]);
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}
export const salvar = (nome: string, conteudo: string) => writeFileSync(`${ESC}/${nome}`, conteudo);
export { spawnSync, mkdirSync, existsSync, readFileSync, rmSync, writeFileSync, env };
