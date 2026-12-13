// Ajuda de teste (nao e teste): cria cliente, ensaio, galeria e fotos pelas ROTAS REAIS (HTTP em memoria). Dados ficticios.
import assert from "node:assert/strict";
import type { montarApp } from "./ajuda-app.ts";
import { trioDeFoto } from "./jpeg-sintetico.ts";

export type App = Awaited<ReturnType<typeof montarApp>>;

let contador = 0;
const zap = () => `(11) 9${String(8000 + (contador % 1000)).padStart(4, "0")}-${String(1000 + (contador++ % 9000)).padStart(4, "0")}`;

export async function semearEnsaio(app: App, cookie: string, nome = "Mariana Souza", data = "2027-03-10", hora = "10:00") {
  const c = await app.pedir("/clientes/novo", { metodo: "POST", cookie, campos: { nome, whatsapp: zap(), tipo: "gestante" } });
  assert.equal(c.status, 303);
  const clienteId = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers.get("location") ?? "")![1];
  const e = await app.pedir("/ensaios/novo", { metodo: "POST", cookie, campos: { cliente: clienteId, tipo: "gestante", data, hora, duracao: "60", local: "estudio", confirmar: "1" } });
  assert.equal(e.status, 303);
  const ensaioId = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers.get("location") ?? "")![1];
  return { clienteId, ensaioId, nome };
}

export const CAMPOS_PADRAO = { titulo: "Gestante - Mariana", texto_marca: "Mariana Souza · #ABC123", intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1" };

export async function criarGaleriaHttp(app: App, cookie: string, ensaioId: string, campos: Record<string, string> = {}) {
  const r = await app.pedir("/galerias/nova", { metodo: "POST", cookie, campos: { ensaio: ensaioId, ...CAMPOS_PADRAO, ...campos } });
  return { resposta: r, id: /\/galerias\/([0-9a-f-]{36})/.exec(r.headers.get("location") ?? "")?.[1] ?? "" };
}

export async function galeriaPronta(app: App, cookie: string, nome = "Mariana Souza", data = "2027-03-10") {
  const e = await semearEnsaio(app, cookie, nome, data);
  const g = await criarGaleriaHttp(app, cookie, e.ensaioId);
  assert.equal(g.resposta.status, 303, "galeria criada");
  return { ...e, galeriaId: g.id };
}

export interface FotoEnviada { fotoId: string; objetos: Record<"alta" | "previa" | "miniatura", { id: string; bytes: number }>; trio: ReturnType<typeof trioDeFoto> }

/** Reserva + 3 PUTs + concluir. Devolve a foto pronta (ou lanca se alguma etapa for recusada). */
export async function enviarFotoHttp(app: App, cookie: string, galeriaId: string, semente: number, tamanhos?: { alta: number; previa: number; miniatura: number }, nome?: string): Promise<FotoEnviada> {
  const trio = trioDeFoto(semente, tamanhos);
  const r = await reservarHttp(app, cookie, galeriaId, trio, semente, nome ? { nome } : {});
  assert.equal(r.status, 201, `reserva: ${r.status} ${JSON.stringify(r.json)}`);
  const objetos = (r.json as { objetos: FotoEnviada["objetos"] }).objetos;
  const fotoId = (r.json as { foto: { id: string } }).foto.id;
  for (const v of ["alta", "previa", "miniatura"] as const) {
    const p = await putHttp(app, cookie, galeriaId, fotoId, v, trio[v]);
    assert.equal(p.status, 200, `PUT ${v}: ${p.status} ${JSON.stringify(p.json)}`);
  }
  const c = await app.pedirCru(`/galerias/${galeriaId}/fotos/${fotoId}/concluir`, { metodo: "POST", cookie, tipo: "application/json", corpo: "{}" });
  assert.equal(c.status, 200);
  return { fotoId, objetos, trio };
}

export async function reservarHttp(app: App, cookie: string, galeriaId: string, trio: ReturnType<typeof trioDeFoto>, semente = 7, extra: Record<string, unknown> = {}) {
  const corpo = { nome: "DSC_0001.jpg", largura: trio.largura, altura: trio.altura, semente, bytes: { alta: trio.alta.length, previa: trio.previa.length, miniatura: trio.miniatura.length }, ...extra };
  const r = await app.pedirCru(`/galerias/${galeriaId}/fotos`, { metodo: "POST", cookie, tipo: "application/json", corpo: JSON.stringify(corpo) });
  return { status: r.status, json: await r.json().catch(() => null) as unknown };
}

export async function putHttp(app: App, cookie: string, galeriaId: string, fotoId: string, variante: string, bytes: Uint8Array | ReadableStream<Uint8Array>, extra: { tipo?: string; origin?: string | null; cabecalhos?: Record<string, string> } = {}) {
  const r = await app.pedirCru(`/galerias/${galeriaId}/fotos/${fotoId}/${variante}`, { metodo: "PUT", cookie, tipo: extra.tipo ?? "image/jpeg", corpo: bytes as BodyInit, origin: extra.origin, cabecalhos: extra.cabecalhos });
  return { status: r.status, json: await r.json().catch(() => null) as unknown };
}
