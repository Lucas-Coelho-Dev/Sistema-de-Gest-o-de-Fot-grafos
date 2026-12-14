import crypto from "node:crypto";
import { R, seguro, post, get, hdr, gerarLink, abrir, api, apiPost, json } from "./lib.ts";

export async function rodar(C: any) {
  const { cA, priv } = C;
  await seguro("L3", async () => {
    const e5 = await C.nova(cA, "Livia Cinco", "2027-04-06", 1, {}, 310);
    const st: number[] = [];
    for (let i = 0; i < 5; i++) st.push((await abrir(e5.link, { codigo: "000000" })).status);
    const certo = await abrir(e5.link);
    R("L3a", "Codigo errado 5 vezes e depois o codigo CERTO", "4x 401 e 5a tentativa 429 (bloqueio); o codigo certo depois do bloqueio tambem 429, sem sessao", `sequencia: ${st.join(",")}; codigo certo apos bloqueio: ${certo.status}, cookie de sessao: ${certo.cookie ? "SIM" : "nao"}`,
      st.slice(0, 4).every((s) => s === 401) && st[4] === 429 && certo.status === 429 && !certo.cookie);
    const ap = await C.nova(cA, "Lavinia Seis", "2027-04-07", 1, {}, 320);
    for (let i = 0; i < 6; i++) { const s = await abrir(ap.link); await apiPost("eventos", { tipo: "viu_galeria" }, s.cookie); }
    const prot = await get(`/galerias/${ap.galeria}/protecao`, cA);
    const alerta = /id="alerta-aparelhos"/.test(prot.texto);
    const trecho = (/(alert|warn)[\s\S]{0,500}/i.exec(prot.texto)?.[0] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
    R("L3b", "6 aparelhos distintos (6 sessoes, cada uma com cookie de aparelho novo) no mesmo link; abrir /galerias/<id>/protecao", "alerta de muitos aparelhos aparece (limiar 5)", `status ${prot.status}; alerta presente: ${alerta}; trecho: "${trecho}"`, prot.status === 200 && alerta);
    const ev = await C.nova(cA, "Lais Evasao", "2027-04-08", 1, {}, 330);
    const fixo = "0123456789abcdef0123456789abcdef";
    let ok8 = 0;
    for (let i = 0; i < 8; i++) { const s = await abrir(ev.link, { aparelho: fixo }); if (s.status === 303) ok8++; }
    const prot2 = await get(`/galerias/${ev.galeria}/protecao`, cA);
    const [{ n }] = await priv("select count(*)::int as n from sessao_cliente where galeria_id = $1", [ev.galeria]);
    const alerta2 = /id="alerta-aparelhos"/.test(prot2.texto);
    R("L3c", "PENDENCIA G17 (2): 8 sessoes abertas reutilizando o MESMO cookie galeria_aparelho (valor escolhido pelo atacante) para fugir do alerta", "documentar: o alerta conta aparelhos pelo cookie; 8 sessoes reais contam como 1 aparelho", `sessoes criadas ${ok8}/8 (ativas no banco: ${n}); alerta de aparelhos exibido: ${alerta2}`, ok8 === 8 && !alerta2, "ACHADO BAIXO confirmado (limitacao conhecida; o teto de 10 sessoes por link continua valendo)");
    for (let i = 0; i < 2; i++) await abrir(ev.link);
    const onze = await abrir(ev.link);
    R("L3d", "Abrir sessao alem do teto de 10 por link (L3/RSK-0018)", "429 'aparelhos demais', nada criado", `status ${onze.status}, cookie: ${onze.cookie ? "SIM" : "nao"}`, onze.status === 429 && !onze.cookie);
    const novoLink = await gerarLink(cA, ap.galeria);
    const velho = await get(ap.link.caminho);
    const novoOk = await abrir(novoLink);
    R("L3e", "Gerar novo link revoga o anterior (1 toque)", "link antigo vira 'Link indisponivel'; novo abre", `link antigo: ${velho.status} (${/Link indisponível/.test(velho.texto) ? "Link indisponivel" : "outro"}); novo: ${novoOk.status}`, velho.status === 404 && /Link indisponível/.test(velho.texto) && novoOk.status === 303);
  });

  await seguro("L4", async () => {
    const e = await C.nova(cA, "Lucia Quatro", "2027-04-09", 2, {}, 400);
    const s = await abrir(e.link);
    const f = json(await api("fotos", s.cookie));
    const url = f.fotos[0].previa;
    const antes = [(await api("galeria", s.cookie)).status, (await get(url, s.cookie)).status, (await get("/galeria", s.cookie)).status];
    await post(`/galerias/${e.galeria}/link/revogar`, {}, cA);
    const d = { galeria: await api("galeria", s.cookie), fotos: await api("fotos", s.cookie), arq: await get(url, s.cookie), pagina: await get("/galeria", s.cookie), fav: await apiPost("favoritos", { foto_id: e.fotos[0].fotoId, favorita: true }, s.cookie), evt: await apiPost("eventos", { tipo: "viu_galeria" }, s.cookie), entrega: await api("entrega", s.cookie) };
    R("L4a", "Revogar o link com a galeria aberta; a mesma sessao chama API, pagina e uma URL de foto JA emitida (valida por 5 min)", "tudo recusado ja na proxima chamada (401/404), sem foto", `antes ${antes.join("/")}; depois: galeria ${d.galeria.status}, fotos ${d.fotos.status}, arquivo ja emitido ${d.arq.status} (${d.arq.body.length}B), /galeria ${d.pagina.status}, favoritar ${d.fav.status}, evento ${d.evt.status}, entrega ${d.entrega.status}`,
      antes.join() === "200,200,200" && [d.galeria, d.fotos, d.arq, d.pagina, d.fav, d.evt, d.entrega].every((r) => r.status === 401 || r.status === 404) && d.arq.body.length < 100);
    const reuso = await abrir(e.link);
    R("L4b", "Reabrir o link revogado (POST com codigo certo) e usar o cookie antigo", "recusado (404 'Link indisponivel'); cookie antigo continua morto", `POST: ${reuso.status}, cookie novo: ${reuso.cookie ? "SIM" : "nao"}; cookie antigo /api: ${(await api("galeria", s.cookie)).status}`, reuso.status === 404 && !reuso.cookie);
    const v = await C.nova(cA, "Lena Vencida", "2027-04-10", 1, {}, 410);
    const sv = await abrir(v.link);
    await priv("update galeria_link set criado_em = now() - interval '2 days', expira_em = now() - interval '1 minute' where galeria_id = $1", [v.galeria]);
    const rv = await api("galeria", sv.cookie);
    R("L4c", "Link vence (expira_em no passado) com a sessao aberta", "proxima chamada da API recusa", `API: ${rv.status}`, rv.status === 401);
    const w = await C.nova(cA, "Lia Sessao", "2027-04-11", 1, {}, 420);
    const sw = await abrir(w.link);
    await priv("update sessao_cliente set expira_em = now() - interval '1 minute' where galeria_id = $1", [w.galeria]);
    const rw = await api("galeria", sw.cookie);
    R("L4d", "Sessao vence (expira_em no passado) com link valido", "API recusa (401)", `API: ${rw.status}`, rw.status === 401);
    const d2 = await C.nova(cA, "Lisa Despub", "2027-04-12", 1, {}, 430);
    const s2 = await abrir(d2.link);
    await post(`/galerias/${d2.galeria}/despublicar`, {}, cA);
    const rr = [await api("galeria", s2.cookie), await api("fotos", s2.cookie), await get(json(await api("fotos", s2.cookie))?.fotos?.[0]?.previa ?? "/arquivos/x.y", s2.cookie)];
    R("L4e", "Despublicar a galeria com a sessao aberta", "API recusa na proxima chamada (404 galeria_indisponivel) e nenhuma foto sai", `galeria ${rr[0].status}, fotos ${rr[1].status}`, rr[0].status === 404 && rr[1].status === 404);
  });
}
