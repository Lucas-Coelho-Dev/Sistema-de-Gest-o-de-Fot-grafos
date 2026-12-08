// Validacoes de entrada (nome, WhatsApp, data). Somente APIs Web: proibido node: aqui.
export type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: string };

const CONTROLE = /[\u0000-\u001f\u007f-\u009f]/;

/** Texto livre de uma linha: tira espacos nas pontas, recusa caracteres de controle e excesso de tamanho. */
export function textoLinha(bruto: unknown, rotulo: string, maximo: number): Resultado<string> {
  const t = typeof bruto === "string" ? bruto.replace(/\s+/g, " ").trim() : "";
  if (CONTROLE.test(t)) return { ok: false, erro: `${rotulo}: há caracteres que não podem ser usados.` };
  if (t.length > maximo) return { ok: false, erro: `${rotulo}: use no máximo ${maximo} caracteres.` };
  return { ok: true, valor: t };
}

/** Texto com quebras de linha (observacoes, endereco, modelos). Normaliza CRLF; recusa controles exceto \n. */
export function textoLongo(bruto: unknown, rotulo: string, maximo: number): Resultado<string> {
  const t = typeof bruto === "string" ? bruto.replace(/\r\n?/g, "\n").trim() : "";
  if (CONTROLE.test(t.replace(/\n/g, ""))) return { ok: false, erro: `${rotulo}: há caracteres que não podem ser usados.` };
  if (t.length > maximo) return { ok: false, erro: `${rotulo}: use no máximo ${maximo} caracteres.` };
  return { ok: true, valor: t };
}

export function validarNomePessoa(bruto: unknown, rotulo = "Nome"): Resultado<string> {
  const r = textoLinha(bruto, rotulo, 120);
  if (!r.ok) return r;
  if (r.valor === "") return { ok: false, erro: `${rotulo}: informe o nome.` };
  if (r.valor.length < 2 || !/\p{L}/u.test(r.valor)) return { ok: false, erro: `${rotulo}: use pelo menos 2 caracteres, com letras.` };
  return r;
}

/**
 * WhatsApp do Brasil. Aceita (11) 90000-0101, +55 11 90000-0101, 11900000101 etc.
 * Guarda so digitos com o codigo do pais: 5511900000101.
 */
export function normalizarWhatsapp(bruto: unknown, rotulo = "WhatsApp"): Resultado<string> {
  const t = typeof bruto === "string" ? bruto.trim() : "";
  if (t === "") return { ok: false, erro: `${rotulo}: informe o número com DDD.` };
  if (!/^[0-9\s()+.\-]+$/.test(t)) return { ok: false, erro: `${rotulo}: use só números, como (11) 90000-0101.` };
  let d = t.replace(/\D/g, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length < 10 || d.length > 11) return { ok: false, erro: `${rotulo}: o número está incompleto ou longo demais. Use DDD + número, como (11) 90000-0101.` };
  const ddd = d.slice(0, 2);
  const local = d.slice(2);
  if (!/^[1-9][1-9]$/.test(ddd)) return { ok: false, erro: `${rotulo}: o DDD não parece válido.` };
  if (local.length === 9 ? local[0] !== "9" : !/^[2-9]/.test(local)) return { ok: false, erro: `${rotulo}: o número não parece válido. Celulares têm 9 dígitos e começam com 9.` };
  return { ok: true, valor: `55${d}` };
}

/** 5511900000101 -> (11) 90000-0101. Valor fora do padrao volta como veio. */
export function formatarWhatsapp(guardado: string): string {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(guardado);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : guardado;
}

/** Data de calendario real, em aaaa-mm-dd ou dd/mm/aaaa. Nao aceita futuro nem antes de 1900. */
export function validarDataNascimento(bruto: unknown, rotulo: string, hoje: Date = new Date()): Resultado<string | null> {
  const t = typeof bruto === "string" ? bruto.trim() : "";
  if (t === "") return { ok: true, valor: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t) ?? (() => { const b = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t); return b ? [b[0], b[3], b[2], b[1]] : null; })();
  const erro = { ok: false as const, erro: `${rotulo}: digite uma data válida no formato dd/mm/aaaa.` };
  if (!m) return erro;
  const [a, me, di] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(a, me - 1, di));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== me - 1 || d.getUTCDate() !== di || a < 1900) return erro;
  if (d.getTime() > Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate())) return { ok: false, erro: `${rotulo}: a data não pode ser no futuro.` };
  return { ok: true, valor: `${m[1]}-${m[2]}-${m[3]}` };
}
