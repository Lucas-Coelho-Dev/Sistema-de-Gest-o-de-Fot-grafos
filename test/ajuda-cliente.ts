// Ajuda de teste (nao e teste) do Lote 4: galeria publicada, link, sessoes da cliente e chamadas da API v1 pelas ROTAS REAIS (HTTP em memoria). Dados ficticios.
import assert from "node:assert/strict";
import { CAMPOS_PADRAO, criarGaleriaHttp, enviarFotoHttp, semearEnsaio, type App } from "./ajuda-galeria.ts";

export const COOKIE_CLIENTE = "galeria_sessao";
export const COOKIE_APARELHO = "galeria_aparelho";
export { type App };

export async function publicada(app: App, o: { fotos?: number; campos?: Record<string, string>; nome?: string; data?: string; cookie?: string; prefixo?: string } = {}) {
  const cookie = o.cookie ?? app.cookieA;
  const nome = o.nome ?? "Mariana Souza";
  const e = await semearEnsaio(app, cookie, nome, o.data ?? "2027-03-10");
  const g = await criarGaleriaHttp(app, cookie, e.ensaioId, { texto_marca: "Marca Ficticia #ABC123", ...(o.campos ?? {}) });
  assert.equal(g.resposta.status, 303, "galeria criada");
  const fotos: string[] = [];
  for (let i = 1; i <= (o.fotos ?? 2); i++) fotos.push((await enviarFotoHttp(app, cookie, g.id, i, undefined, `${o.prefixo ?? "IMG"}_${String(i).padStart(4, "0")}.jpg`)).fotoId);
  const p = await app.pedir(`/galerias/${g.id}/publicar`, { metodo: "POST", cookie, campos: { confirmar_nome: nome } });
  assert.equal(p.status, 303, "galeria publicada");
  return { ...e, galeriaId: g.id, fotos, cookie };
}

export async function gerarLink(app: App, galeriaId: string, cookie = app.cookieA) {
  const r = await app.pedir(`/galerias/${galeriaId}/link`, { metodo: "POST", cookie, campos: {} });
  const corpo = await r.text();
  const url = /id="link-url"[^>]*value="([^"]+)"/.exec(corpo)?.[1];
  assert.ok(url, "link gerado");
  return { caminho: new URL(url).pathname, codigo: /id="link-codigo">(\d{6})</.exec(corpo)?.[1] ?? null };
}

export interface Aparelho { cookie: string; aparelho: string | null }

/** Abre uma sessao da cliente como o navegador: POST /g/<token> com o codigo. `aparelho` = cookie do aparelho (para o MESMO aparelho reabrir). */
export async function abrirSessaoCompleta(app: App, l: { caminho: string; codigo: string | null }, o: { aparelho?: string | null; sessaoAnterior?: string | null; userAgent?: string; extras?: Record<string, string> } = {}) {
  const cookies = [o.sessaoAnterior ? `${COOKIE_CLIENTE}=${o.sessaoAnterior}` : "", o.aparelho ? `${COOKIE_APARELHO}=${o.aparelho}` : ""].filter(Boolean).join("; ");
  const r = await app.pedirCru(l.caminho, {
    metodo: "POST", tipo: "application/x-www-form-urlencoded", corpo: new URLSearchParams(l.codigo ? { codigo: l.codigo } : {}).toString(),
    cookie: cookies || undefined, cabecalhos: { ...(o.userAgent ? { "user-agent": o.userAgent } : {}), ...(o.extras ?? {}) },
  });
  const setCookie = r.headers.getSetCookie?.() ?? [];
  const sessao = /galeria_sessao=([A-Za-z0-9_-]{43})/.exec(setCookie.join("\n"))?.[1] ?? null;
  const aparelho = /galeria_aparelho=([0-9a-f]{32})/.exec(setCookie.join("\n"))?.[1] ?? null;
  return { resposta: r, status: r.status, sessao, aparelho, cookie: sessao ? `${COOKIE_CLIENTE}=${sessao}` : "", setCookie };
}

export async function abrirSessao(app: App, l: { caminho: string; codigo: string | null }, o: Parameters<typeof abrirSessaoCompleta>[2] = {}): Promise<string> {
  const r = await abrirSessaoCompleta(app, l, o);
  assert.equal(r.status, 303, "sessao aberta");
  assert.ok(r.cookie, "cookie da cliente");
  return r.cookie;
}

export interface OpcoesApi { metodo?: string; cookie?: string; corpo?: unknown; tipo?: string | null; origin?: string | null }
export async function api(app: App, rota: string, o: OpcoesApi = {}) {
  const metodo = o.metodo ?? "GET";
  const corpo = o.corpo === undefined ? (metodo === "POST" ? "{}" : undefined) : typeof o.corpo === "string" ? o.corpo : JSON.stringify(o.corpo);
  const r = await app.pedirCru(`/api/v1/cliente/${rota}`, {
    metodo, cookie: o.cookie, corpo, origin: o.origin, tipo: o.tipo === null ? undefined : (o.tipo ?? (metodo === "POST" ? "application/json" : undefined)),
  });
  const texto = await r.text();
  let json: Record<string, any> | null = null;
  try { json = JSON.parse(texto); } catch { /* nao era JSON */ }
  return { status: r.status, headers: r.headers, texto, json: json as Record<string, any> };
}

export async function cenario(o: Parameters<typeof publicada>[1] = {}) {
  const { montarApp } = await import("./ajuda-app.ts");
  const app = await montarApp();
  const g = await publicada(app, o);
  const l = await gerarLink(app, g.galeriaId);
  const cookie = await abrirSessao(app, l);
  return { app, g, l, cookie };
}
