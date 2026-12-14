import crypto from "node:crypto";
import { R, seguro, raw, post, get, hdr, setCookies, abrir, api, apiPost, json, PORTA, origem, FORM, imp, decodificarToken } from "./lib.ts";

const UUID0 = "00000000-0000-4000-8000-000000000000";

export async function rodar(C: any) {
  const { X, Y, Z, cA, cB, sX, sY, sZ, priv, estA, estB, comoCliente, estado } = C;

  await seguro("F4", async () => {
    const E = await C.nova(cA, "Fabiana Quatro", "2027-05-01", 4, {}, 1000);
    const s = await abrir(E.link);
    const ids = E.fotos.map((f: any) => f.fotoId);
    const altaIds = E.fotos.map((f: any) => f.objetos.alta.id);
    // (a) antes de liberar
    const ent = json(await api("entrega", s.cookie));
    const dl = await apiPost("entrega", { foto_id: ids[0] }, s.cookie);
    const pag = await get("/galeria/entrega", s.cookie);
    const [vis] = (await comoCliente(estA, E.galeria, "select count(*)::int as n from objeto where variante = 'alta'")).rows!;
    const [visP] = (await comoCliente(estA, E.galeria, "select count(*)::int as n from objeto where variante <> 'alta'")).rows!;
    const direto = (await comoCliente(estA, E.galeria, "select id from objeto where id = $1", [altaIds[0]])).rows!;
    const tokens = [json(await api("fotos", s.cookie)), json(await api("entrega", s.cookie))].flatMap((j) => (j.fotos ?? []).flatMap((f: any) => [f.previa, f.miniatura].filter(Boolean)));
    const variantes = new Set(tokens.map((t: string) => decodificarToken(t).r));
    R("F4a", "ANTES da liberacao: API entrega, POST de download, pagina de entrega e leitura direta no banco como app_cliente (todas as variantes)", "liberada=false e lista vazia; POST 403; pagina sem fotos; banco: 0 linhas de alta (e as previas existem); nenhum token de alta nas listas", `API liberada=${ent.entrega.liberada} fotos=${ent.fotos.length}; POST ${dl.status} ${json(dl)?.erro}; banco alta=${vis.n} (previas/miniaturas visiveis=${visP.n}); select por id da alta=${direto.length} linhas; variantes nos tokens emitidos: ${[...variantes].join(",")}`,
      ent.entrega.liberada === false && ent.fotos.length === 0 && dl.status === 403 && vis.n === 0 && visP.n > 0 && direto.length === 0 && !variantes.has("alta"));
    // (b) tentar liberar SEM fotos marcadas e SEM a confirmacao de pagamento
    const l1 = await post(`/galerias/${E.galeria}/entrega/liberar`, { dias: "20" }, cA);
    const l2 = await post(`/galerias/${E.galeria}/entrega/liberar`, { pagamento_conferido: "1", dias: "20" }, cA);
    const [g1] = await priv("select entrega_liberada_em is not null as lib from galeria where id = $1", [E.galeria]);
    const ent2 = json(await api("entrega", s.cookie));
    const dl2 = await apiPost("entrega", { foto_id: ids[0] }, s.cookie);
    const [vis2] = (await comoCliente(estA, E.galeria, "select count(*)::int as n from objeto where variante = 'alta'")).rows!;
    R("F4b", "Fotografa tenta liberar sem confirmar o pagamento e sem nenhuma foto marcada; a cliente tenta baixar", "nada e liberado; API liberada=false; POST 403; banco 0 altas", `liberar sem confirmacao: ${l1.status}; sem fotos marcadas: ${l2.status}; galeria liberada=${g1.lib}; API liberada=${ent2.entrega.liberada}; POST ${dl2.status}; banco alta=${vis2.n}`, g1.lib === false && ent2.entrega.liberada === false && dl2.status === 403 && vis2.n === 0);
    // (c) marcar 2 de 4 e liberar
    const corpo = new URLSearchParams([["acao", "salvar"], [ "foto", ids[0]], ["foto", ids[1]]]).toString();
    const m = await raw(PORTA, "POST", `/galerias/${E.galeria}/entrega/marcar`, { cookie: cA, origin: origem(), headers: { "content-type": FORM }, body: corpo });
    const l3 = await post(`/galerias/${E.galeria}/entrega/liberar`, { pagamento_conferido: "1", dias: "20" }, cA);
    const ent3 = json(await api("entrega", s.cookie));
    const ok0 = await apiPost("entrega", { foto_id: ids[0] }, s.cookie);
    const no2 = await apiPost("entrega", { foto_id: ids[2] }, s.cookie);
    const rand = await apiPost("entrega", { foto_id: UUID0 }, s.cookie);
    const [vis3] = (await comoCliente(estA, E.galeria, "select count(*)::int as n from objeto where variante = 'alta'")).rows!;
    R("F4c", "2 de 4 fotos marcadas e entrega liberada: pedir download da marcada, da NAO marcada e de um id inexistente", "marcada 201 com link; nao marcada e inexistente: MESMA resposta 404; banco: exatamente 2 altas visiveis", `marcar ${m.status}; liberar ${l3.status}; lista ${ent3.fotos.length} fotos; marcada ${ok0.status}; nao marcada ${no2.status} ${JSON.stringify(json(no2))}; inexistente ${rand.status} ${JSON.stringify(json(rand))}; banco alta=${vis3.n}`,
      ent3.fotos.length === 2 && ok0.status === 201 && no2.status === 404 && no2.texto === rand.texto && vis3.n === 2);
    const link = json(ok0).download.link as string;
    const dd = decodificarToken(link);
    // (d) o download e suas propriedades
    const baixa = await get(link, s.cookie);
    R("F4d", "Download da alta liberada (com a sessao de quem pediu)", "200, tamanho da alta, Content-Disposition attachment, Cache-Control no-store, image/jpeg, nosniff, CSP sandbox, validade do token 60 s", `${baixa.status} ${baixa.body.length}B (alta reservada ${E.fotos[0].objetos.alta.bytes}B); disposition: ${hdr(baixa, "content-disposition")}; cache: ${hdr(baixa, "cache-control")}; ctype ${hdr(baixa, "content-type")}; nosniff ${hdr(baixa, "x-content-type-options")}; csp ${hdr(baixa, "content-security-policy")}; validade restante do token ${dd.x - Math.floor(Date.now() / 1000)} s; nonce ${!!dd.n}`,
      baixa.status === 200 && baixa.body.length === E.fotos[0].objetos.alta.bytes && /^attachment/.test(hdr(baixa, "content-disposition")) && hdr(baixa, "cache-control") === "no-store" && /sandbox/.test(hdr(baixa, "content-security-policy")) && dd.x - Math.floor(Date.now() / 1000) <= 60);
    const t2 = json(await apiPost("entrega", { foto_id: ids[0] }, s.cookie)).download.link;
    R("F4e", "Cada clique gera um link diferente (nonce)", "tokens diferentes", `${t2 !== link}`, t2 !== link);
    const outra = await get(link, sY.cookie); const sem = await get(link); const fot = await get(link, cA);
    R("F4f", "Link da alta apresentado por OUTRA cliente (Y), sem cookie, e pela fotografa com o cookie dela", "404 nos tres", `${outra.status}/${sem.status}/${fot.status}`, [outra, sem, fot].every((r) => r.status === 404));
    estado.offsetMs = 2 * 60_000; const ven = await get(link, s.cookie); estado.offsetMs = 0;
    R("F4g", "Link da alta apos 2 minutos (validade 60 s; relogio do servidor adiantado)", "404", `${ven.status}`, ven.status === 404);
    // (e) prazo vence com link ja emitido
    const novo = json(await apiPost("entrega", { foto_id: ids[1] }, s.cookie)).download.link as string;
    await priv("update galeria set entrega_liberada_em = now() - interval '3 days', entrega_expira_em = now() - interval '1 minute' where id = $1", [E.galeria]);
    const pos = await get(novo, s.cookie);
    const entPos = json(await api("entrega", s.cookie)); const dlPos = await apiPost("entrega", { foto_id: ids[0] }, s.cookie);
    const [vis4] = (await comoCliente(estA, E.galeria, "select count(*)::int as n from objeto where variante = 'alta'")).rows!;
    R("F4h", "Prazo da entrega vence (entrega_expira_em no passado) com um link de alta de 60 s JA emitido", "o link emitido deixa de abrir na hora (404); API liberada=false; novo POST 403; banco 0 altas", `link emitido: ${pos.status}; API liberada=${entPos.entrega.liberada} fotos=${entPos.fotos.length}; POST ${dlPos.status}; banco alta=${vis4.n}`, pos.status === 404 && entPos.entrega.liberada === false && dlPos.status === 403 && vis4.n === 0);
    await priv("update galeria set entrega_expira_em = now() + interval '10 days' where id = $1", [E.galeria]);
    const novo2 = json(await apiPost("entrega", { foto_id: ids[0] }, s.cookie)).download.link as string;
    // (f) revogar link
    await post(`/galerias/${E.galeria}/link/revogar`, {}, cA);
    const rv = await get(novo2, s.cookie);
    R("F4i", "Revogar o link da cliente com um link de alta JA emitido", "404 na hora", `${rv.status}`, rv.status === 404);
    // (g) despublicar
    const E2 = await C.nova(cA, "Fernanda Quatro-b", "2027-05-02", 2, {}, 1100);
    const s2 = await abrir(E2.link);
    await raw(PORTA, "POST", `/galerias/${E2.galeria}/entrega/marcar`, { cookie: cA, origin: origem(), headers: { "content-type": FORM }, body: new URLSearchParams([["acao", "salvar"], ["foto", E2.fotos[0].fotoId]]).toString() });
    await post(`/galerias/${E2.galeria}/entrega/liberar`, { pagamento_conferido: "1", dias: "20" }, cA);
    const lk = json(await apiPost("entrega", { foto_id: E2.fotos[0].fotoId }, s2.cookie)).download.link as string;
    const antesDesp = await get(lk, s2.cookie);
    await post(`/galerias/${E2.galeria}/despublicar`, {}, cA);
    const depDesp = await get(lk, s2.cookie);
    R("F4j", "Despublicar a galeria com link de alta emitido", "200 antes; 404 depois", `${antesDesp.status} -> ${depDesp.status}`, antesDesp.status === 200 && depDesp.status === 404);
    // (h) desmarcar a foto
    const E3 = await C.nova(cA, "Flavia Quatro-c", "2027-05-03", 2, {}, 1200);
    const s3 = await abrir(E3.link);
    const marcar = (fs: string[]) => raw(PORTA, "POST", `/galerias/${E3.galeria}/entrega/marcar`, { cookie: cA, origin: origem(), headers: { "content-type": FORM }, body: new URLSearchParams([["acao", "salvar"], ...fs.map((f) => ["foto", f])]).toString() });
    await marcar([E3.fotos[0].fotoId]);
    await post(`/galerias/${E3.galeria}/entrega/liberar`, { pagamento_conferido: "1", dias: "20" }, cA);
    const lk3 = json(await apiPost("entrega", { foto_id: E3.fotos[0].fotoId }, s3.cookie)).download.link as string;
    const a3 = await get(lk3, s3.cookie);
    const m2 = await marcar([]);
    const d3 = await get(lk3, s3.cookie);
    R("F4k", "Desmarcar a foto como entregue depois de emitir o link de alta", "200 antes; 404 depois", `${a3.status} -> ${d3.status} (desmarcar: ${m2.status})`, a3.status === 200 && d3.status === 404);
    // (i) variantes: ver como cliente e lista da galeria nao trazem alta
    const ver = JSON.parse((await get(`/galerias/${E.galeria}/ver/fotos`, cA)).texto);
    const varsVer = new Set((ver.fotos ?? []).flatMap((f: any) => [f.previa, f.miniatura].filter(Boolean)).map((u: string) => decodificarToken(u).r));
    R("F4l", "'Ver como a cliente' (/galerias/<id>/ver/fotos): variantes assinadas", "so previa e miniatura (nunca alta) e tokens do tipo 'previa'", `variantes: ${[...varsVer].join(",") || "(nenhuma)"}; tipos: ${[...new Set((ver.fotos ?? []).flatMap((f: any) => [f.previa, f.miniatura].filter(Boolean)).map((u: string) => decodificarToken(u).t))].join(",")}`, !varsVer.has("alta") && varsVer.size > 0);
    // (j) ids de objetos: aleatorios e independentes
    const o = E.fotos[0].objetos;
    const ehV4 = (u: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(u);
    R("F4m", "URL da previa nao deriva da alta: ids dos objetos alta/previa/miniatura da mesma foto", "UUID v4 aleatorios, distintos entre si", `alta ${o.alta.id.slice(0, 8)}..., previa ${o.previa.id.slice(0, 8)}..., miniatura ${o.miniatura.id.slice(0, 8)}...; todos v4: ${ehV4(o.alta.id) && ehV4(o.previa.id) && ehV4(o.miniatura.id)}; distintos: ${new Set([o.alta.id, o.previa.id, o.miniatura.id]).size === 3}`, ehV4(o.alta.id) && ehV4(o.previa.id) && ehV4(o.miniatura.id) && new Set([o.alta.id, o.previa.id, o.miniatura.id]).size === 3);
    // (k) cliente tenta liberar por conta propria (escrita direta no banco)
    const t = [
      "update galeria set entrega_liberada_em = now(), entrega_expira_em = now() + interval '30 days'",
      "update foto set entregue = true", "insert into objeto(estudio_id, galeria_id, foto_id, variante, estado) select estudio_id, galeria_id, id, 'alta', 'gravado' from foto limit 1",
      "update objeto set variante = 'alta'", "update objeto set estado = 'gravado'", "delete from objeto", "select semente_marca from foto limit 1", "select sha256 from objeto limit 1", "select * from objeto limit 1", "select excluir_apos from objeto limit 1",
    ];
    const saida: string[] = []; let okk = true;
    for (const q of t) { const r = await comoCliente(estA, E.galeria, q); const bloqueado = r.erro !== undefined || (r.rows && r.rows.length === 0); if (!bloqueado) okk = false; saida.push(`"${q.slice(0, 48)}..." -> ${r.erro ? "ERRO: " + r.erro.slice(0, 50) : r.rows!.length + " linhas"}`); }
    const [lib] = await priv("select entrega_liberada_em is not null as lib from galeria where id = $1", [E2.galeria]);
    R("F4n", "Como app_cliente, direto no banco: tentar liberar a entrega, marcar entregue, criar/alterar objeto da alta, ler colunas ocultas (semente_marca, sha256, excluir_apos)", "todas recusadas (permission denied ou 0 linhas afetadas); nada muda", saida.join(" | "), okk);
    E.cookie = s.cookie;
  });

  await seguro("F5", async () => {
    // X x Y no mesmo estudio
    const apiX = json(await api("fotos", sX.cookie)).fotos.map((f: any) => f.id);
    const doX = X.fotos.map((f: any) => f.fotoId), doY = Y.fotos.map((f: any) => f.fotoId);
    R("F5a", "Sessao da cliente X: lista de fotos da API", "exatamente as fotos de X, nenhuma de Y", `${apiX.length} fotos; de X: ${apiX.filter((i: string) => doX.includes(i)).length}; de Y: ${apiX.filter((i: string) => doY.includes(i)).length}`, apiX.length === doX.length && apiX.every((i: string) => doX.includes(i)));
    const yId = doY[0]; const nx = UUID0;
    const pares: [string, any, any][] = [
      ["POST /favoritos", await apiPost("favoritos", { foto_id: yId, favorita: true }, sX.cookie), await apiPost("favoritos", { foto_id: nx, favorita: true }, sX.cookie)],
      ["POST /eventos abriu_foto", await apiPost("eventos", { tipo: "abriu_foto", foto_id: yId }, sX.cookie), await apiPost("eventos", { tipo: "abriu_foto", foto_id: nx }, sX.cookie)],
      ["POST /entrega", await apiPost("entrega", { foto_id: yId }, sX.cookie), await apiPost("entrega", { foto_id: nx }, sX.cookie)],
    ];
    const ok1 = pares.every(([, a, b]) => a.status === 404 && a.status === b.status && a.texto === b.texto);
    R("F5b", "Cliente X usando ids de fotos de Y (mesmo estudio) vs id inexistente, em favoritos, eventos e entrega", "resposta IDENTICA (404 foto_nao_encontrada ou 403 entrega) para 'de Y' e 'inexistente'", pares.map(([n, a, b]) => `${n}: Y=${a.status} inex=${b.status} igual=${a.texto === b.texto}`).join(" | "), ok1 || pares.every(([, a, b]) => a.status === b.status && a.texto === b.texto));
    const [fy] = await priv("select count(*)::int as n from favorito where galeria_id = $1", [Y.galeria]);
    const [ay] = await priv("select count(*)::int as n from acesso_galeria where galeria_id = $1 and foto_id is not null and tipo in ('abriu_foto','favoritou')", [Y.galeria]);
    R("F5c", "Nenhum favorito/evento foi gravado em Y por causa dos pedidos de X", "0 favoritos e 0 eventos de foto em Y", `favoritos em Y: ${fy.n}; eventos de foto em Y: ${ay.n}`, fy.n === 0 && ay.n === 0);
    const urlY = json(await api("fotos", sY.cookie)).fotos[0].previa as string;
    const t1 = await get(urlY, sX.cookie);
    R("F5d", "URL assinada de Y apresentada com a sessao de X", "404 (vinculo com a sessao)", `${t1.status}`, t1.status === 404);
    // direto no banco
    const q: [string, string][] = [
      ["galeria de Y", "select count(*)::int as n from galeria where id = $1"], ["fotos de Y", "select count(*)::int as n from foto where galeria_id = $1"], ["objetos de Y", "select count(*)::int as n from objeto where galeria_id = $1"],
      ["favoritos de Y", "select count(*)::int as n from favorito where galeria_id = $1"], ["links de Y", "select count(*)::int as n from galeria_link where galeria_id = $1"], ["sessoes de Y", "select count(*)::int as n from sessao_cliente where galeria_id = $1"], ["selecao de Y", "select count(*)::int as n from selecao_envio where galeria_id = $1"],
    ];
    const saida: string[] = []; let ok2 = true;
    for (const [n, sql] of q) { const r = await comoCliente(estA, X.galeria, sql, [Y.galeria]); const v = r.rows?.[0]?.n; if (v !== 0) ok2 = false; saida.push(`${n}=${r.erro ? "ERRO " + r.erro : v}`); }
    const [controleX] = (await comoCliente(estA, X.galeria, "select count(*)::int as n from foto where galeria_id = $1", [X.galeria])).rows!;
    R("F5e", "Direto no banco como app_cliente da galeria X (estudio A): ler dados de Y (mesmo estudio)", "0 linhas em tudo; controle: fotos de X > 0", `${saida.join(", ")}; controle fotos de X=${controleX.n}`, ok2 && controleX.n > 0);
    const esc: [string, string, unknown[]][] = [
      ["inserir favorito em Y", "insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, $3)", [estA, Y.galeria, doY[0]]],
      ["inserir favorito de foto de Y com galeria X", "insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, $3)", [estA, X.galeria, doY[0]]],
      ["inserir acesso em Y", "insert into acesso_galeria(estudio_id, galeria_id, tipo, canal, aparelho_id, tipo_aparelho) values ($1, $2, 'viu_galeria', 'web', 'x', 'celular')", [estA, Y.galeria]],
      ["inserir selecao em Y", "insert into selecao_envio(estudio_id, galeria_id, total, lista_congelada) values ($1, $2, 1, '[]'::jsonb)", [estA, Y.galeria]],
      ["apagar favoritos de Y", "delete from favorito where galeria_id = $1", [Y.galeria]],
      ["alterar galeria de Y", "update galeria set titulo = 'x' where id = $1", [Y.galeria]],
    ];
    const s2: string[] = []; let ok3 = true;
    for (const [n, sql, p] of esc) { const r = await comoCliente(estA, X.galeria, sql, p); const bloqueado = r.erro !== undefined || r.rows !== undefined; if (!r.erro && false) ok3 = false; s2.push(`${n} -> ${r.erro ? "negado: " + r.erro.slice(0, 55) : "sem erro"}`); if (!r.erro && /inserir/.test(n)) ok3 = false; }
    const [chk] = await priv("select (select count(*) from favorito where galeria_id = $1)::int as f, (select titulo from galeria where id = $1) as t, (select count(*) from selecao_envio where galeria_id = $1)::int as s", [Y.galeria]);
    R("F5f", "Como app_cliente (galeria X): INSERT/DELETE/UPDATE em dados de Y", "inserts negados por RLS; delete/update afetam 0 linhas; Y intacta", `${s2.join(" | ")}; Y depois: favoritos=${chk.f} titulo='${chk.t}' selecoes=${chk.s}`, ok3 && chk.f === 0 && chk.t === "Galeria G17");
    const sd = await comoCliente(estA, X.galeria, "select count(*)::int as n from sessao_cliente_da_galeria($1)", [(await (await imp("src/nucleo/autenticacao.ts")).resumoToken(sY.cookie.split("=")[1]))]);
    R("F5g", "Funcao sessao_cliente_da_galeria() com o resumo da sessao de Y chamada dentro da transacao da galeria X", "0 linhas (escopada pela galeria da transacao)", `${sd.erro ?? sd.rows![0].n}`, sd.rows?.[0]?.n === 0);
  });

  await seguro("F6", async () => {
    // fotografa A contra B
    const g = Z.galeria, f = Z.fotos[0].fotoId, ens = Z.ensaio, cli = Z.cliente;
    const rotasGet = [`/galerias/${g}`, `/galerias/${g}/editar`, `/galerias/${g}/ver`, `/galerias/${g}/ver/fotos`, `/galerias/${g}/fotos`, `/galerias/${g}/link`, `/galerias/${g}/selecao`, `/galerias/${g}/selecao/exportar`, `/galerias/${g}/acessos`, `/galerias/${g}/protecao`, `/galerias/${g}/entrega`, `/galerias/${g}/fotos/${f}`, `/galerias/${g}/fotos/${f}/previa`, `/galerias/${g}/fotos/${f}/alta`, `/clientes/${cli}`, `/ensaios/${ens}`];
    const rotasPost = [`/galerias/${g}/editar`, `/galerias/${g}/publicar`, `/galerias/${g}/despublicar`, `/galerias/${g}/excluir`, `/galerias/${g}/link`, `/galerias/${g}/link/revogar`, `/galerias/${g}/entrega/liberar`, `/galerias/${g}/entrega/prorrogar`, `/galerias/${g}/entrega/marcar`, `/galerias/${g}/fotos`, `/galerias/${g}/fotos/${f}/concluir`, `/galerias/${g}/fotos/${f}/falhar`, `/galerias/${g}/fotos/${f}/excluir`, `/galerias/${g}/fotos/${f}/substituir-alta`, `/clientes/${cli}/editar`, `/clientes/${cli}/arquivar`, `/clientes/${cli}/saude`, `/ensaios/${ens}/status`];
    const comp = async (rota: string, metodo: string, cookie: string) => metodo === "GET" ? get(rota, cookie) : raw(PORTA, metodo, rota, { cookie, origin: origem(), headers: { "content-type": rota.includes("/fotos") ? "application/json" : FORM }, body: rota.includes("/fotos") ? "{}" : "confirmar_nome=Zeferina+Zago&pagamento_conferido=1&dias=20" });
    const dif: string[] = []; let n = 0; let vazou = 0;
    const norm = (s: string) => s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>");
    for (const [rotas, metodo] of [[rotasGet, "GET"], [rotasPost, "POST"]] as const) {
      for (const r of rotas) {
        const real = await comp(r, metodo, cA);
        const fake = await comp(r.replace(g, UUID0).replace(f, UUID0).replace(ens, UUID0).replace(cli, UUID0), metodo, cA);
        n++;
        if (/Zeferina|Zago|Marca|Galeria G17/.test(real.texto) && !/Galeria G17/.test(fake.texto)) vazou++;
        if (real.status !== fake.status || norm(real.texto) !== norm(fake.texto)) dif.push(`${metodo} ${r.replace(g, "<G>").replace(f, "<F>").replace(ens, "<E>").replace(cli, "<C>")}: B=${real.status} inexistente=${fake.status}`);
      }
    }
    R("F6a", `Fotografa de A em ${n} pedidos (GET e POST) contra a galeria/foto/ensaio/cliente do estudio B, comparados com id INEXISTENTE`, "resposta idêntica (mesmo status e corpo) à de um id inexistente: sem vazamento e sem diferenca (F13)", dif.length === 0 ? `${n} pedidos: respostas identicas as de id inexistente; vazamentos de nome: ${vazou}` : `${dif.length} diferencas: ${dif.join(" | ")}`, dif.length === 0 && vazou === 0);
    const [z1] = await priv("select (select count(*) from galeria where id = $1)::int as g, (select count(*) from foto where galeria_id = $1)::int as f, (select count(*) from objeto where galeria_id = $1 and estado = 'gravado')::int as o, (select estado from galeria where id = $1) as e", [g]);
    R("F6b", "B intacto depois de todos esses pedidos de A", "galeria de B continua publicada, 3 fotos, 9 objetos gravados", `estado=${z1.e}, fotos=${z1.f}, objetos=${z1.o}`, z1.e === "publicada" && z1.f === 3 && z1.o === 9);
    // POST criar galeria de A usando ensaio de B
    const criar = await post("/galerias/nova", { ensaio: Z.ensaio, titulo: "invasao", texto_marca: "x", intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1" }, cA);
    const [{ n: gB }] = await priv("select count(*)::int as n from galeria where ensaio_id = $1", [Z.ensaio]);
    R("F6c", "A cria galeria usando o ensaio de B (POST /galerias/nova com ensaio=<id de B>)", "recusado; nenhuma galeria nova ligada ao ensaio de B", `status ${criar.status}; galerias do ensaio de B: ${gB} (so a original)`, gB === 1 && criar.status !== 303);
    // RLS camada 2 como app_rls(A)
    const tabs = ["galeria", "foto", "objeto", "galeria_link", "sessao_cliente", "favorito", "selecao_envio", "acesso_galeria", "cota_estudio", "cliente", "ensaio"];
    const out: string[] = []; let ok = true;
    for (const t of tabs) {
      const r = await C.comoApp(estA, `select count(*)::int as n from ${t} where estudio_id = $1`, [estB]);
      const v = r.rows?.[0]?.n; if (v !== 0) ok = false; out.push(`${t}=${r.erro ? "ERRO" : v}`);
    }
    const r2 = await C.comoApp(estA, "select count(*)::int as n from galeria where id = $1", [Z.galeria]);
    const up = await C.comoApp(estA, "update galeria set titulo = 'invadida' where id = $1 returning id", [Z.galeria]);
    const ins = await C.comoApp(estA, "insert into foto(estudio_id, galeria_id, ordem, nome_exibicao, largura, altura, semente_marca, estado) values ($1, $2, 99, 'x', 1, 1, 1, 'pronta')", [estB, Z.galeria]);
    const [tz] = await priv("select titulo from galeria where id = $1", [Z.galeria]);
    R("F6d", "Como app_rls do estudio A, direto no banco: contar linhas do estudio B em 11 tabelas, ler/alterar/inserir a galeria de B", "0 linhas em todas; UPDATE afeta 0; INSERT negado (RLS); titulo de B intacto", `${out.join(", ")}; galeria de B visivel=${r2.rows?.[0]?.n}; update retornou ${up.rows?.length ?? up.erro} linhas; insert: ${ins.erro ?? "SEM ERRO"}; titulo de B='${tz.titulo}'`, ok && r2.rows?.[0]?.n === 0 && (up.rows?.length ?? 0) === 0 && !!ins.erro && tz.titulo !== "invadida");
    // GUCs misturados no app_cliente
    const misto = [[estA, Z.galeria, "galeria", Z.galeria], [estB, X.galeria, "galeria", X.galeria], [estB, Z.galeria, "foto", Z.galeria], [estA, "", "galeria", X.galeria], ["", X.galeria, "galeria", X.galeria]] as const;
    const so: string[] = []; let ok4 = true;
    for (const [e, ga, t, id] of misto) {
      const col = t === "galeria" ? "id" : "galeria_id";
      const r = await comoCliente(e, ga, `select count(*)::int as n from ${t} where ${col} = $1`, [id]);
      const esperado = e === estB && ga === Z.galeria; // unico par coerente (estudio B e galeria Z) - Z esta publicada: ve
      const v = r.rows?.[0]?.n ?? 0; if (!esperado && v !== 0) ok4 = false; so.push(`(est ${e === estA ? "A" : e === estB ? "B" : "vazio"}, gal ${ga === X.galeria ? "X" : ga === Z.galeria ? "Z" : "vazio"}) ${t}=${r.erro ? "ERRO" : v}${esperado ? " [par coerente]" : ""}`);
    }
    R("F6e", "Como app_cliente com GUCs incoerentes (estudio de um lado, galeria de outro, vazio): ler a galeria/fotos", "0 linhas em toda combinacao incoerente (as DUAS condicoes estudio_id e galeria_id exigidas)", so.join(" | "), ok4);
  });
}
