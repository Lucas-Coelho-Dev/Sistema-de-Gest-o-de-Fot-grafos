// Biblioteca de ataque da QA (G17). Servidor proprio, banco temporario, 127.0.0.1. Dados ficticios.
import http from "node:http";
import crypto from "node:crypto";

export const APP = process.argv[5] ?? "<app>";
export const imp = (rel: string) => import(`${APP}/${rel}`);

export interface Resp { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer; texto: string; ms: number }
export function raw(porta: number, metodo: string, alvo: string, o: { cookie?: string; headers?: Record<string, string>; body?: Buffer | string; origin?: string | null } = {}): Promise<Resp> {
  return new Promise((resolve, reject) => {
    const h: Record<string, string> = { host: `127.0.0.1:${porta}`, ...(o.headers ?? {}) };
    if (o.cookie) h.cookie = o.cookie;
    if (o.origin) h.origin = o.origin;
    const corpo = o.body === undefined ? undefined : Buffer.isBuffer(o.body) ? o.body : Buffer.from(o.body);
    if (corpo) h["content-length"] = String(corpo.length);
    const t0 = performance.now();
    const req = http.request({ host: "127.0.0.1", port: porta, method: metodo, path: alvo, headers: h }, (res) => {
      const partes: Buffer[] = [];
      res.on("data", (d) => partes.push(d));
      res.on("end", () => { const body = Buffer.concat(partes); resolve({ status: res.statusCode ?? 0, headers: res.headers as never, body, texto: body.toString("utf8"), ms: performance.now() - t0 }); });
    });
    req.on("error", reject);
    if (corpo) req.write(corpo);
    req.end();
  });
}
export const setCookies = (r: Resp): string[] => { const v = r.headers["set-cookie"]; return Array.isArray(v) ? v : v ? [v] : []; };
export const hdr = (r: Resp, n: string): string => { const v = r.headers[n.toLowerCase()]; return Array.isArray(v) ? v.join(", ") : (v ?? ""); };
export const sha = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex").slice(0, 16);

export interface Linha { id: string; ataque: string; esperado: string; obtido: string; ok: boolean; evidencia: string }
export const LINHAS: Linha[] = [];
export function R(id: string, ataque: string, esperado: string, obtido: string, ok: boolean, evidencia = "") {
  LINHAS.push({ id, ataque, esperado, obtido, ok, evidencia });
  console.log(`${ok ? "OK    " : "FALHOU"} ${id} | ${ataque.slice(0, 90)} | ${obtido.slice(0, 160)}`);
}
export async function seguro(id: string, fn: () => Promise<void>) {
  try { await fn(); } catch (e) { R(id, "(erro do roteiro de ataque)", "executar", `EXCECAO: ${(e as Error).stack?.split("\n").slice(0, 3).join(" / ")}`, false); }
}

export let PORTA = 4351;
export const setPorta = (p: number) => { PORTA = p; };
export const origem = () => `http://127.0.0.1:${PORTA}`;
export const FORM = "application/x-www-form-urlencoded";
export const post = (rota: string, campos: Record<string, string>, cookie?: string, extra: Record<string, string> = {}) =>
  raw(PORTA, "POST", rota, { cookie, origin: origem(), headers: { "content-type": FORM, ...extra }, body: new URLSearchParams(campos).toString() });
export const get = (rota: string, cookie?: string, extra: Record<string, string> = {}) => raw(PORTA, "GET", rota, { cookie, headers: extra });
export const jpost = (rota: string, corpo: unknown, cookie?: string, o: { origin?: string | null; tipo?: string | null; headers?: Record<string, string> } = {}) =>
  raw(PORTA, "POST", rota, { cookie, origin: o.origin === undefined ? origem() : o.origin, headers: { ...(o.tipo === null ? {} : { "content-type": o.tipo ?? "application/json" }), ...(o.headers ?? {}) }, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) });

export async function login(email: string, senha: string): Promise<string> {
  const r = await post("/entrar", { email, senha });
  const t = /sessao=([A-Za-z0-9_-]+)/.exec(setCookies(r).join("\n"))?.[1];
  if (!t) throw new Error(`login falhou ${r.status}`);
  return `sessao=${t}`;
}
let zapN = 0;
const zap = () => `(11) 9${String(8000 + zapN).padStart(4, "0")}-${String(1000 + zapN++).padStart(4, "0")}`;

export async function criarEnsaio(cookie: string, nome: string, data: string) {
  const c = await post("/clientes/novo", { nome, whatsapp: zap(), tipo: "gestante" }, cookie);
  const cliente = /\/clientes\/([0-9a-f-]{36})/.exec(hdr(c, "location"))?.[1];
  if (!cliente) throw new Error(`cliente nao criado ${c.status} loc=${hdr(c, "location")} ${c.texto.slice(0, 200)}`);
  const e = await post("/ensaios/novo", { cliente, tipo: "gestante", data, hora: "10:00", duracao: "60", local: "estudio", confirmar: "1" }, cookie);
  const ensaio = /\/ensaios\/([0-9a-f-]{36})/.exec(hdr(e, "location"))?.[1];
  if (!ensaio) throw new Error(`ensaio nao criado ${e.status} ${e.texto.slice(0, 300)}`);
  return { cliente, ensaio, nome };
}
export async function criarGaleria(cookie: string, ensaio: string, extra: Record<string, string> = {}) {
  const g = await post("/galerias/nova", { ensaio, titulo: "Galeria G17", texto_marca: "Cliente Teste · #ABC123", intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1", ...extra }, cookie);
  const id = /\/galerias\/([0-9a-f-]{36})/.exec(hdr(g, "location"))?.[1];
  if (!id) throw new Error(`galeria nao criada ${g.status} ${g.texto.slice(0, 300)}`);
  return id;
}

export interface Foto { fotoId: string; objetos: Record<"alta" | "previa" | "miniatura", { id: string; bytes: number }> }
export async function enviarFoto(cookie: string, galeriaId: string, semente: number, nome = `IMG_${semente}.jpg`, trio?: any): Promise<Foto> {
  const { trioDeFoto } = await imp("test/jpeg-sintetico.ts");
  const t = trio ?? trioDeFoto(semente);
  const r = await jpost(`/galerias/${galeriaId}/fotos`, { nome, largura: t.largura, altura: t.altura, semente, bytes: { alta: t.alta.length, previa: t.previa.length, miniatura: t.miniatura.length } }, cookie);
  if (r.status !== 201) throw new Error(`reserva ${r.status} ${r.texto.slice(0, 200)}`);
  const j = JSON.parse(r.texto);
  for (const v of ["alta", "previa", "miniatura"] as const) {
    const p = await raw(PORTA, "PUT", `/galerias/${galeriaId}/fotos/${j.foto.id}/${v}`, { cookie, origin: origem(), headers: { "content-type": "image/jpeg" }, body: Buffer.from(t[v]) });
    if (p.status !== 200) throw new Error(`PUT ${v} ${p.status} ${p.texto.slice(0, 200)}`);
  }
  const c = await jpost(`/galerias/${galeriaId}/fotos/${j.foto.id}/concluir`, "{}", cookie);
  if (c.status !== 200) throw new Error(`concluir ${c.status} ${c.texto.slice(0, 200)}`);
  return { fotoId: j.foto.id, objetos: j.objetos };
}
export async function publicar(cookie: string, galeria: string, nome: string) {
  const p = await post(`/galerias/${galeria}/publicar`, { confirmar_nome: nome }, cookie);
  if (p.status !== 303) throw new Error(`publicar ${p.status} ${p.texto.slice(0, 300)}`);
}
export async function gerarLink(cookie: string, galeria: string) {
  const r = await post(`/galerias/${galeria}/link`, {}, cookie);
  const url = /id="link-url"[^>]*value="([^"]+)"/.exec(r.texto)?.[1];
  if (!url) throw new Error(`link nao gerado ${r.status}`);
  return { caminho: new URL(url).pathname, token: new URL(url).pathname.slice(3), codigo: /id="link-codigo">(\d{6})</.exec(r.texto)?.[1] ?? null };
}
export interface Sessao { cookie: string; aparelho: string | null; status: number; resp: Resp }
export async function abrir(l: { caminho: string; codigo: string | null }, o: { aparelho?: string | null; sessaoAnterior?: string | null; ua?: string; codigo?: string } = {}): Promise<Sessao> {
  const ck = [o.sessaoAnterior ? `galeria_sessao=${o.sessaoAnterior}` : "", o.aparelho ? `galeria_aparelho=${o.aparelho}` : ""].filter(Boolean).join("; ");
  const cod = o.codigo ?? l.codigo;
  const r = await raw(PORTA, "POST", l.caminho, { cookie: ck || undefined, origin: origem(), headers: { "content-type": FORM, ...(o.ua ? { "user-agent": o.ua } : {}) }, body: new URLSearchParams(cod ? { codigo: cod } : {}).toString() });
  const sc = setCookies(r).join("\n");
  const s = /galeria_sessao=([A-Za-z0-9_-]{43})/.exec(sc)?.[1] ?? null;
  return { cookie: s ? `galeria_sessao=${s}` : "", aparelho: /galeria_aparelho=([0-9a-f]{32})/.exec(sc)?.[1] ?? null, status: r.status, resp: r };
}
export const api = (rota: string, cookie?: string) => get(`/api/v1/cliente/${rota}`, cookie);
export const apiPost = (rota: string, corpo: unknown, cookie?: string, o: Parameters<typeof jpost>[3] = {}) => jpost(`/api/v1/cliente/${rota}`, corpo, cookie, o);
export const json = (r: Resp): any => { try { return JSON.parse(r.texto); } catch { return null; } };
export function decodificarToken(caminho: string) {
  const t = caminho.replace("/arquivos/", "");
  return JSON.parse(Buffer.from(t.split(".")[0], "base64url").toString("utf8"));
}
