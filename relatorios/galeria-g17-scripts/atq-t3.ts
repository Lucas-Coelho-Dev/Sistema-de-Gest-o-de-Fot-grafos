import { R, seguro, get, abrir, api, json, hdr, post, gerarLink } from "./lib.ts";

const PROIBIDAS: [string, RegExp][] = [
  ["impede print/captura (sem negacao)", /(?<!n[aã]o )(?<!nem )\bimpede(m)?\b[^.<]{0,40}(print|captura|screenshot|c[oó]pia|foto da tela)/i],
  ["bloqueia print/captura", /\bbloquei(a|am|o)\b[^.<]{0,30}(print|captura|screenshot|foto da tela)/i],
  ["protegido contra print/copia", /protegid[ao]s?\s+contra\s+(print|c[oó]pia|captura)/i],
  ["a prova de", /(?:à|a) prova de (print|c[oó]pia|captura|vazamento)/i],
  ["impossivel copiar", /imposs[ií]vel\s+(copiar|capturar|printar|salvar)/i],
  ["ninguem consegue", /ningu[eé]m\s+(consegue|pode)\s+(copiar|capturar|salvar|printar)/i],
  ["100% seguro/protegido", /100\s?%\s*(seguro|protegid|blindad)/i],
  ["blindada", /blindad[ao]/i],
  ["antipirataria/DRM", /\b(DRM|FLAG_SECURE|antipirat)/i],
  ["nao pode ser copiada/salva", /n[aã]o pode(m)? ser (copiad|salv|capturad)/i],
  ["garantimos / garantia de", /garant(imos|e|ia)\b[^.<]{0,40}(prote|print|c[oó]pia|seguran)/i],
];
const txt = (h: string) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

export async function rodar(C: any) {
  const { X, cA, sX, estado } = C;
  await seguro("T3", async () => {
    const E = await C.nova(cA, "Tereza Varredura", "2027-08-01", 2, {}, 3000);
    const s = await abrir(E.link);
    await post(`/galerias/${E.galeria}/entrega/marcar`, {}, cA);
    const pgs: [string, any][] = [
      ["/g/<token> (pagina do link)", await get(E.link.caminho)], ["/galeria", await get("/galeria", s.cookie)], ["/galeria/entrega", await get("/galeria/entrega", s.cookie)],
      ["/assets/galeria.js", await get("/assets/galeria.js")], ["/assets/entrega.js", await get("/assets/entrega.js")],
      ["API galeria", await api("galeria", s.cookie)], ["API entrega", await api("entrega", s.cookie)], ["API fotos", await api("fotos", s.cookie)],
      ["painel: lista de galerias", await get("/galerias", cA)], ["painel: nova galeria", await get(`/galerias/nova?ensaio=${E.ensaio}`, cA)], ["painel: ficha", await get(`/galerias/${E.galeria}`, cA)], ["painel: editar", await get(`/galerias/${E.galeria}/editar`, cA)],
      ["painel: link e codigo", await get(`/galerias/${E.galeria}/link`, cA)], ["painel: protecao", await get(`/galerias/${E.galeria}/protecao`, cA)], ["painel: acessos", await get(`/galerias/${E.galeria}/acessos`, cA)], ["painel: entrega", await get(`/galerias/${E.galeria}/entrega`, cA)],
      ["painel: selecao", await get(`/galerias/${E.galeria}/selecao`, cA)], ["painel: ver como a cliente", await get(`/galerias/${E.galeria}/ver`, cA)], ["painel: inicio", await get("/inicio", cA)], ["painel: configuracoes", await get("/configuracoes", cA)],
      ["landing /apresentacao", await get("/apresentacao")], ["/assets/envio.js", await get("/assets/envio.js")], ["/assets/ver.js", await get("/assets/ver.js")], ["/assets/entrega-painel.js", await get("/assets/entrega-painel.js")],
    ];
    // a pagina do link e a galeria da cliente em modo "sem codigo" tambem
    const proibidas: string[] = []; const mencoes: string[] = []; const semAviso: string[] = [];
    for (const [nome, r] of pgs) {
      const t = txt(r.texto);
      for (const [rot, re] of PROIBIDAS) { const m = re.exec(t); if (m) proibidas.push(`${nome}: [${rot}] "...${t.slice(Math.max(0, m.index - 40), m.index + 100)}..."`); }
      const fr = t.split(/(?<=[.!?])\s+/).filter((f) => /\b(print|captura|screenshot|foto da tela|copiar|copia)\b/i.test(f));
      if (fr.length) mencoes.push(`${nome}: ${fr.slice(0, 4).map((x) => `"${x.slice(0, 160)}"`).join(" ; ")}`);
    }
    const reaviso = /n[aã]o impede print nem foto da tela/i;
    const temAviso = (n: string) => reaviso.test(txt(pgs.find(([k]) => k === n)![1].texto)) || reaviso.test(txt((pgs.find(([k]) => k === "/assets/galeria.js")![1] as any).texto));
    const aviso = { galeriaJs: reaviso.test(txt(pgs.find(([k]) => k === "/galeria")![1].texto)), protecao: reaviso.test(txt(pgs.find(([k]) => k === "painel: protecao")![1].texto)) };
    R("T3a", `Varredura T3 ao vivo: ${pgs.length} paginas/scripts/JSON (cliente: link, galeria, entrega, JS, API; painel: 12 telas; landing) contra ${PROIBIDAS.length} padroes de promessa de bloqueio`, "nenhuma promessa de impedir print/captura/copia", proibidas.length === 0 ? "0 ocorrencias" : proibidas.join(" || "), proibidas.length === 0);
    R("T3b", "Frase honesta presente: 'o site nao impede print nem foto da tela' na galeria da cliente (JS) e na tela 'Protecao desta galeria'", "presente nas duas", `pagina /galeria da cliente: ${aviso.galeriaJs}; painel protecao: ${aviso.protecao}`, aviso.galeriaJs && aviso.protecao);
    (await import("node:fs")).writeFileSync(`${C.PASTA}/t3-frases.txt`, mencoes.join("\n"));
    R("T3c", "Todas as frases que mencionam print/captura/copia nas telas (para leitura humana)", "so linguagem honesta (dificulta, rastreia, nao impede)", mencoes.join(" || ").slice(0, 6000), true, "leitura manual no relatorio");
    // textos de WhatsApp (link e codigo)
    const lk = txt((await get(`/galerias/${E.galeria}/link`, cA)).texto);
    // mensagens wa.me decodificadas
    const g = await post(`/galerias/${E.galeria}/link`, {}, cA);
    const was = [...g.texto.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)].map((m) => decodeURIComponent(m[1].split("text=")[1] ?? "").replace(/\+/g, " "));
    const prom = was.filter((w) => PROIBIDAS.some(([, re]) => re.test(w)));
    R("T3d", "Modelos de mensagem wa.me do link e do codigo (decodificados)", "sem promessa de bloqueio; o codigo vai em mensagem separada", `${was.length} mensagens: ${was.map((w) => `"${w.slice(0, 140).replace(/\n/g, " / ").replace(/\d{6}/, "<codigo>")}"`).join(" | ")}; com promessa: ${prom.length}`, was.length === 2 && prom.length === 0 && !was[0].includes(E.link.codigo));
  });
}
