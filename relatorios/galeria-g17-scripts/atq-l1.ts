import crypto from "node:crypto";
import { R, seguro, raw, post, get, hdr, setCookies, sha, gerarLink, abrir, api, apiPost, json } from "./lib.ts";

const mediana = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const tokenAleatorio = () => crypto.randomBytes(32).toString("base64url");
const resumo = (r: any) => `status ${r.status}, corpo ${r.body.length}B sha ${sha(r.body)}, set-cookie ${setCookies(r).length}`;

export async function rodar(C: any) {
  const { X, cA, priv } = C;
  await seguro("L1", async () => {
    const e1 = await C.nova(cA, "Larissa Um", "2027-04-01", 1, {}, 100);
    const revog = e1.link;
    await post(`/galerias/${e1.galeria}/link/revogar`, {}, cA);
    const e2 = await C.nova(cA, "Luana Dois", "2027-04-02", 1, {}, 110);
    await priv("update galeria_link set criado_em = now() - interval '2 days', expira_em = now() - interval '1 day' where galeria_id = $1", [e2.galeria]);
    const e3 = await C.nova(cA, "Lidia Tres", "2027-04-03", 1, {}, 120);
    await post(`/galerias/${e3.galeria}/despublicar`, {}, cA);
    const alvos: Record<string, string> = {
      "aleatorio(256 bits)": `/g/${tokenAleatorio()}`, "revogado": revog.caminho, "vencido": e2.link.caminho, "galeria despublicada": e3.link.caminho,
      "malformado curto": "/g/abc", "malformado com barras": "/g/abc/def", "longo 400 car.": `/g/${"A".repeat(400)}`, "vazio": "/g/",
    };
    const saidas: Record<string, any> = {};
    for (const [n, c] of Object.entries(alvos)) saidas[n] = await get(c);
    const base = saidas["aleatorio(256 bits)"];
    const iguais = Object.entries(saidas).every(([, r]) => r.status === base.status && r.texto === base.texto && hdr(r, "content-type") === hdr(base, "content-type") && hdr(r, "cache-control") === hdr(base, "cache-control"));
    R("L1a", "GET /g/<token> para: aleatorio valido em formato, revogado, vencido, galeria despublicada, e 4 formas malformadas (curto, com barras, 400 car., vazio)", "mesmo status, mesmo corpo e mesmos cabecalhos em todos os casos", Object.entries(saidas).map(([n, r]) => `${n}: ${resumo(r)}`).join(" | "), iguais, "get /g/<x>");
    const posts: Record<string, any> = {};
    posts["aleatorio"] = await post(`/g/${tokenAleatorio()}`, { codigo: "123456" });
    posts["revogado (codigo certo)"] = await post(revog.caminho, { codigo: revog.codigo! });
    posts["vencido (codigo certo)"] = await post(e2.link.caminho, { codigo: e2.link.codigo! });
    posts["despublicada (codigo certo)"] = await post(e3.link.caminho, { codigo: e3.link.codigo! });
    const pb = posts["aleatorio"];
    const pi = Object.values(posts).every((r: any) => r.status === pb.status && r.texto === pb.texto && setCookies(r).length === 0);
    R("L1b", "POST /g/<token> com codigo (certo para os que existiram) em aleatorio, revogado, vencido, despublicada", "mesma resposta (status e corpo), sem cookie", Object.entries(posts).map(([n, r]: any) => `${n}: ${resumo(r)}`).join(" | "), pi);
    const amostra = async (c: string) => { const t: number[] = []; for (let i = 0; i < 40; i++) t.push((await get(c)).ms); return mediana(t); };
    const tAleat = await amostra(`/g/${tokenAleatorio()}`); const tRev = await amostra(revog.caminho); const tVenc = await amostra(e2.link.caminho);
    const tAtivo = await amostra(X.link.caminho);
    const dif = Math.max(Math.abs(tAleat - tRev), Math.abs(tAleat - tVenc));
    R("L1c", "Tempo de resposta (mediana de 40 GET): token aleatorio x revogado x vencido (e, para referencia, ativo)", "diferenca pequena (< 5 ms e sem padrao evidente)", `aleatorio ${tAleat.toFixed(1)} ms, revogado ${tRev.toFixed(1)} ms, vencido ${tVenc.toFixed(1)} ms, (ativo ${tAtivo.toFixed(1)} ms)`, dif < 5, "medicao local, 40 amostras cada; com o npm test rodando em paralelo");
    const [h] = await priv("select count(*)::int as n from galeria_link where token_hash = $1", [X.link.token]);
    const [h2] = await priv("select count(*)::int as n from galeria_link where token_hash = encode(sha256(convert_to($1,'UTF8')),'hex')", [X.link.token]);
    R("L1d", "Banco guarda o token em claro? (procura o token em galeria_link.token_hash e o SHA-256 dele)", "token em claro: 0 linhas; SHA-256: 1 linha", `em claro ${h.n}, SHA-256 ${h2.n}`, h.n === 0 && h2.n === 1);
  });

  await seguro("L2", async () => {
    const e = await C.nova(cA, "Lorena Dois", "2027-04-04", 2, {}, 200);
    const antes = (await priv("select count(*)::int as n from acesso_galeria where galeria_id = $1", [e.galeria]))[0].n;
    const nsess = (await priv("select count(*)::int as n from sessao_cliente where galeria_id = $1", [e.galeria]))[0].n;
    const g = await get(e.link.caminho);
    const depois = (await priv("select count(*)::int as n from acesso_galeria where galeria_id = $1", [e.galeria]))[0].n;
    const nsess2 = (await priv("select count(*)::int as n from sessao_cliente where galeria_id = $1", [e.galeria]))[0].n;
    R("L2a", "GET /g/<token> valido (como o pre-visualizador do WhatsApp)", "200, sem Set-Cookie, nenhuma sessao e nenhum acesso gravado, token ausente do corpo", `status ${g.status}, set-cookie ${setCookies(g).length}, acessos ${antes}->${depois}, sessoes ${nsess}->${nsess2}, token no corpo: ${g.texto.includes(e.link.token)}`,
      g.status === 200 && setCookies(g).length === 0 && antes === depois && nsess === nsess2 && !g.texto.includes(e.link.token), "ajuste QA 1");
    const h = (n: string) => hdr(g, n);
    R("L2b", "Cabecalhos da pagina do link", "Cache-Control no-store, Referrer-Policy origin, X-Robots-Tag noindex, frame-ancestors 'none', nosniff", `cache-control: ${h("cache-control")}; referrer-policy: ${h("referrer-policy")}; x-robots-tag: ${h("x-robots-tag")}; csp frame-ancestors: ${/frame-ancestors 'none'/.test(h("content-security-policy"))}; x-frame-options: ${h("x-frame-options")}; nosniff: ${h("x-content-type-options")}`,
      h("cache-control") === "no-store" && h("referrer-policy") === "origin" && /noindex/.test(h("x-robots-tag")) && /frame-ancestors 'none'/.test(h("content-security-policy")) && h("x-content-type-options") === "nosniff");
    const p = await abrir(e.link);
    R("L2c", "POST /g/<token> com o codigo", "303 sem corpo, Location /galeria (sem token), cookie HttpOnly + SameSite=Lax, no-store", `status ${p.status}, location ${hdr(p.resp, "location")}, corpo ${p.resp.body.length}B, no-store ${hdr(p.resp, "cache-control")}, set-cookie: ${setCookies(p.resp).map((c) => c.replace(/=[^;]+/, "=<valor>")).join(" || ")}`,
      p.status === 303 && hdr(p.resp, "location") === "/galeria" && p.resp.body.length === 0 && hdr(p.resp, "cache-control") === "no-store" && setCookies(p.resp).every((c) => /HttpOnly/.test(c) && /SameSite=Lax/.test(c)));
    const vistos = [await get("/galeria", p.cookie), await get("/galeria/entrega", p.cookie), await api("galeria", p.cookie), await api("fotos", p.cookie), await api("entrega", p.cookie), await api("favoritos", p.cookie)];
    R("L2d", "Token no corpo/cabecalhos de /galeria, /galeria/entrega e API v1 (galeria, fotos, entrega, favoritos)", "token nunca aparece", `vazamentos: ${vistos.filter((r) => r.texto.includes(e.link.token) || JSON.stringify(r.headers).includes(e.link.token)).length} de ${vistos.length}`,
      vistos.every((r) => !r.texto.includes(e.link.token) && !JSON.stringify(r.headers).includes(e.link.token)));
    const tabelas = (await priv("select table_name as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'")).map((t: any) => t.n);
    const achados: string[] = [];
    for (const t of tabelas) {
      const [r] = await priv(`select count(*)::int as n from "${t}" x where x::text like $1 or x::text like $2`, [`%${e.link.token}%`, `%${p.cookie.split("=")[1]}%`]);
      if (r.n > 0) achados.push(`${t}:${r.n}`);
    }
    R("L2e", "Varredura de TODAS as tabelas do banco procurando o token do link e o token da sessao em claro", "nenhuma tabela contem (so SHA-256)", `${tabelas.length} tabelas varridas; achados: ${achados.join(", ") || "nenhum"}`, achados.length === 0);
  });
}
