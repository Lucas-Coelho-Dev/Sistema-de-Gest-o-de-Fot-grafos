import crypto from "node:crypto";
import { R, seguro, raw, post, get, hdr, setCookies, abrir, api, apiPost, PORTA, origem, FORM } from "./lib.ts";

export async function rodar(C: any) {
  const { cA, priv } = C;
  await seguro("L5", async () => {
    const e = await C.nova(cA, "Livia Cinco-b", "2027-04-12", 1, {}, 500);
    const s1 = await abrir(e.link);
    const ck = setCookies(s1.resp).find((c) => c.startsWith("galeria_sessao="))!;
    R("L5a", "Atributos do cookie da sessao da cliente", "nome proprio galeria_sessao (diferente de 'sessao'), HttpOnly, SameSite=Lax, Path=/, Max-Age; sem Domain; Secure so na Fase 2", ck.replace(/=[^;]+/, "=<valor>"), /HttpOnly/.test(ck) && /SameSite=Lax/.test(ck) && /Path=\//.test(ck) && /Max-Age=\d+/.test(ck) && !/Domain/i.test(ck) && !ck.startsWith("sessao="));
    const s2 = await abrir(e.link, { sessaoAnterior: s1.cookie.split("=")[1], aparelho: s1.aparelho });
    const a1 = (await api("galeria", s1.cookie)).status, a2 = (await api("galeria", s2.cookie)).status;
    R("L5b", "Nova troca no mesmo aparelho (cookie antigo enviado no POST)", "sessao nova; cookie antigo deixa de valer", `novo cookie diferente: ${s2.cookie !== s1.cookie}; antigo /api: ${a1}; novo /api: ${a2}`, s2.cookie !== s1.cookie && a1 === 401 && a2 === 200);
    const fix = crypto.randomBytes(32).toString("base64url");
    const s3 = await abrir(e.link, { sessaoAnterior: fix });
    const af = (await api("galeria", `galeria_sessao=${fix}`)).status;
    R("L5c", "Fixacao de sessao: POST com galeria_sessao=<valor escolhido pelo atacante, formato valido>", "servidor ignora e cria o PROPRIO token; o valor do atacante nunca vale", `novo cookie != valor do atacante: ${s3.cookie !== `galeria_sessao=${fix}`}; /api com o valor do atacante: ${af}`, s3.cookie !== `galeria_sessao=${fix}` && af === 401);
    const adult = s2.cookie.slice(0, -1) + (s2.cookie.endsWith("A") ? "B" : "A");
    const r1 = await api("galeria", adult), r2 = await api("galeria", "galeria_sessao=x"), r3 = await api("galeria", `galeria_sessao=${"A".repeat(43)}`);
    R("L5d", "Cookie adulterado (1 caractere), curto, e 43 caracteres inventados", "401 nos tres", `${r1.status}/${r2.status}/${r3.status}`, [r1, r2, r3].every((r) => r.status === 401));
    const [h] = await priv("select count(*)::int as n from sessao_cliente where id = $1", [s2.cookie.split("=")[1]]);
    R("L5e", "Banco guarda o token da sessao em claro?", "0 linhas com o token; so o SHA-256", `em claro: ${h.n}`, h.n === 0);
    const rf = await api("galeria", cA);
    R("L5f", "Cookie da fotografa usado na API da cliente", "401", `${rf.status}`, rf.status === 401);
  });

  await seguro("L6", async () => {
    const e = await C.nova(cA, "Lara Seis", "2027-04-13", 2, {}, 600);
    const s = await abrir(e.link);
    const corpo = { foto_id: e.fotos[0].fotoId, favorita: true };
    const t: Record<string, any> = {};
    t["Origin estranha"] = await apiPost("favoritos", corpo, s.cookie, { origin: "http://evil.example" });
    t["Origin null"] = await apiPost("favoritos", corpo, s.cookie, { origin: "null" });
    t["Origin 127.0.0.1 outra porta"] = await apiPost("favoritos", corpo, s.cookie, { origin: "http://127.0.0.1:9999" });
    t["sem Origin e sem Referer"] = await apiPost("favoritos", corpo, s.cookie, { origin: null });
    t["Referer estranho sem Origin"] = await apiPost("favoritos", corpo, s.cookie, { origin: null, headers: { referer: "http://evil.example/x" } });
    t["formulario x-www-form-urlencoded"] = await apiPost("favoritos", "foto_id=" + corpo.foto_id + "&favorita=true", s.cookie, { tipo: FORM });
    t["text/plain"] = await apiPost("favoritos", JSON.stringify(corpo), s.cookie, { tipo: "text/plain" });
    t["multipart/form-data"] = await apiPost("favoritos", "x", s.cookie, { tipo: "multipart/form-data; boundary=x" });
    t["sem Content-Type"] = await apiPost("favoritos", JSON.stringify(corpo), s.cookie, { tipo: null });
    t["Origin estranha em /selecao"] = await apiPost("selecao", {}, s.cookie, { origin: "http://evil.example" });
    t["Origin estranha em /eventos"] = await apiPost("eventos", { tipo: "viu_galeria" }, s.cookie, { origin: "http://evil.example" });
    t["Origin estranha em /entrega"] = await apiPost("entrega", { foto_id: e.fotos[0].fotoId }, s.cookie, { origin: "http://evil.example" });
    t["PUT /favoritos"] = await raw(PORTA, "PUT", "/api/v1/cliente/favoritos", { cookie: s.cookie, origin: origem(), headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    t["DELETE /favoritos"] = await raw(PORTA, "DELETE", "/api/v1/cliente/favoritos", { cookie: s.cookie, origin: origem() });
    R("L6a", `CSRF na API v1: ${Object.keys(t).length} variacoes de pedido de escrita com a sessao valida da cliente`, "todos recusados (403/405), nenhuma gravacao", Object.entries(t).map(([n, r]: any) => `${n}: ${r.status}`).join(" | "), Object.values(t).every((r: any) => r.status === 403 || r.status === 405));
    const [fav] = await priv("select count(*)::int as n from favorito where galeria_id = $1", [e.galeria]);
    R("L6b", "Nenhum favorito foi gravado pelos pedidos recusados", "0 favoritos", `${fav.n}`, fav.n === 0);
    const ok = await apiPost("favoritos", corpo, s.cookie);
    R("L6c", "Controle positivo: mesmo pedido com Origin certa e application/json", "200", `${ok.status}`, ok.status === 200);
    const g2 = await raw(PORTA, "POST", e.link.caminho, { origin: "http://evil.example", headers: { "content-type": FORM }, body: `codigo=${e.link.codigo}` });
    const g3 = await raw(PORTA, "POST", e.link.caminho, { headers: { "content-type": FORM }, body: `codigo=${e.link.codigo}` });
    const g1 = await post(e.link.caminho, { codigo: e.link.codigo! });
    R("L6d", "POST /g/<token> com Origin estranha e sem Origin", "403, sem cookie de sessao", `estranha: ${g2.status} (cookie ${setCookies(g2).length}); sem origem: ${g3.status} (cookie ${setCookies(g3).length}); controle ${g1.status}`, g2.status === 403 && g3.status === 403 && setCookies(g2).length === 0 && setCookies(g3).length === 0 && g1.status === 303);
    // painel: POST com Origin estranha (CSRF contra a fotografa)
    const pf = await raw(PORTA, "POST", `/galerias/${e.galeria}/link`, { cookie: cA, origin: "http://evil.example", headers: { "content-type": FORM }, body: "" });
    const pf2 = await raw(PORTA, "POST", `/galerias/${e.galeria}/despublicar`, { cookie: cA, headers: { "content-type": FORM }, body: "" });
    R("L6e", "CSRF contra o painel da fotografa (gerar link, despublicar) com Origin estranha e sem Origin", "403", `${pf.status} / ${pf2.status}`, pf.status === 403 && pf2.status === 403);
  });
}
