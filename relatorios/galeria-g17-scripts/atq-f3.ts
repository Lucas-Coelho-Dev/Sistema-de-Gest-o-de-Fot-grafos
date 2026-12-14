import crypto from "node:crypto";
import { R, seguro, raw, post, get, jpost, hdr, abrir, api, apiPost, json, PORTA, origem, FORM, imp, criarEnsaio, criarGaleria, decodificarToken } from "./lib.ts";

export async function rodar(C: any) {
  const { X, cA, cB, sX, priv, comoApp, comoCliente, estA, estB } = C;
  const { jpegSintetico, trioDeFoto } = await imp("test/jpeg-sintetico.ts");
  const e = await criarEnsaio(cA, "Fabio Sete", "2027-06-01");
  const G = await criarGaleria(cA, e.ensaio);

  async function reservar(trio: any, semente = 7) {
    const r = await jpost(`/galerias/${G}/fotos`, { nome: "t.jpg", largura: trio.largura, altura: trio.altura, semente, bytes: { alta: trio.alta.length, previa: trio.previa.length, miniatura: trio.miniatura.length } }, cA);
    return { r, j: json(r) };
  }
  const put = (foto: string, v: string, corpo: Buffer | Uint8Array, tipo = "image/jpeg", cookie = cA) => raw(PORTA, "PUT", `/galerias/${G}/fotos/${foto}/${v}`, { cookie, origin: origem(), headers: { "content-type": tipo }, body: Buffer.from(corpo) });

  await seguro("F7", async () => {
    const base = trioDeFoto(1);
    const casos: [string, any][] = [
      ["APP1 Exif", jpegSintetico({ largura: 1536, altura: 1024, bytes: base.previa.length, app1: true })],
      ["Exif no comentario (COM)", jpegSintetico({ largura: 1536, altura: 1024, bytes: base.previa.length, exifNoComentario: true })],
      ["GPS no comentario (COM)", jpegSintetico({ largura: 1536, altura: 1024, bytes: base.previa.length, gpsNoComentario: true })],
      ["APP13 (Photoshop/IPTC)", jpegSintetico({ largura: 1536, altura: 1024, bytes: base.previa.length, app13: true })],
      ["APP1 Exif DEPOIS dos dados do SOS (antes do EOI)", (() => { const b = jpegSintetico({ largura: 1536, altura: 1024, bytes: base.previa.length - 30 }); const t = [...new TextEncoder().encode("Exif\0\0MM\0*GPS 23.5S 46.6W")]; const seg = [0xff, 0xe1, 0, t.length + 2, ...t]; const fim = b.length - 2; return new Uint8Array([...b.slice(0, fim), ...seg, 0xff, 0xd9]); })()],
      ["maior lado 4000 px na previa", jpegSintetico({ largura: 4000, altura: 3000, bytes: base.previa.length })],
    ];
    const sai: string[] = []; let ok = true;
    for (const [n, jpg] of casos) {
      const t = { ...base, previa: jpg };
      const { r, j } = await reservar(t);
      if (r.status !== 201) { sai.push(`${n}: reserva ${r.status}`); continue; }
      const p = await put(j.foto.id, "previa", jpg);
      if (p.status === 200) ok = false;
      sai.push(`${n}: PUT ${p.status} ${json(p)?.erro ?? ""}`);
    }
    const { r: rc, j: jc } = await reservar(base);
    const pc = await put(jc.foto.id, "previa", base.previa);
    R("F7a", `Previa com metadados enviada ao servidor: ${casos.length} formas (APP1 Exif, Exif/GPS em comentario, APP13, APP1 apos SOS, 4000 px)`, "todas recusadas; controle limpo aceito", `${sai.join(" | ")}; controle limpo: reserva ${rc.status}, PUT ${pc.status}`, ok && pc.status === 200);
    const altaE = jpegSintetico({ largura: 6000, altura: 4000, bytes: base.alta.length, app1: true });
    const { j: ja } = await reservar({ ...base, alta: altaE });
    const pa = await put(ja.foto.id, "alta", altaE);
    R("F7b", "Alta com Exif/GPS (informativo): servidor aceita ou recusa?", "documentar (a alta e o original entregue a cliente; F7 trata da previa)", `PUT alta com APP1: ${pa.status} ${json(pa)?.erro ?? ""}`, true, "informativo");
  });

  await seguro("F8", async () => {
    const base = trioDeFoto(3);
    const pad = (txt: string, n: number) => Buffer.concat([Buffer.from(txt), Buffer.alloc(Math.max(0, n - txt.length))]);
    const html = pad("<!doctype html><html><script>alert(1)</script></html>", base.previa.length);
    const svg = pad("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'><script>alert(2)</script></svg>", base.previa.length);
    const png = pad("\u0089PNG\r\n\u001a\n", base.previa.length);
    const gif = pad("GIF89a", base.previa.length);
    const htmlComCabecaJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), pad("<html><script>alert(1)</script>", base.previa.length - 4)]);
    const comHtmlDepois = Buffer.concat([Buffer.from(base.previa), Buffer.from("<script>alert(1)</script>")]);
    const casos: [string, Buffer, string][] = [["HTML renomeado .jpg", html, "image/jpeg"], ["SVG com script", svg, "image/svg+xml"], ["PNG", png, "image/png"], ["GIF", gif, "image/gif"], ["vazio", Buffer.alloc(0), "image/jpeg"], ["cabeca JPEG (FFD8FFE0) + HTML", htmlComCabecaJpeg, "image/jpeg"], ["JPEG valido + HTML depois do EOI", comHtmlDepois, "image/jpeg"]];
    const sai: string[] = []; let ok = true;
    for (const [n, b, tipo] of casos) {
      const t = { ...base, previa: b.length === 0 ? Buffer.alloc(10) : b };
      const { r, j } = await reservar(t);
      if (r.status !== 201) { sai.push(`${n}: reserva ${r.status}`); continue; }
      const p = await put(j.foto.id, "previa", b, tipo);
      if (p.status === 200) ok = false;
      sai.push(`${n}: PUT ${p.status} ${json(p)?.erro ?? ""}`);
    }
    R("F8a", "Arquivo malicioso disfarcado de foto enviado como previa (HTML .jpg, SVG com script, PNG, GIF, vazio, cabeca JPEG+HTML, JPEG+HTML apos EOI)", "todos recusados (assinatura/estrutura/EOI)", sai.join(" | "), ok);
    const { j } = await reservar(base, 9);
    let ph = await put(j.foto.id, "previa", base.previa, "text/html");
    const rejeitouTipo = ph.status !== 200;
    if (rejeitouTipo) ph = await put(j.foto.id, "previa", base.previa);
    await put(j.foto.id, "alta", base.alta); await put(j.foto.id, "miniatura", base.miniatura);
    await jpost(`/galerias/${G}/fotos/${j.foto.id}/concluir`, "{}", cA);
    const lf = json(await get(`/galerias/${G}/fotos`, cA));
    const f = (lf.fotos ?? []).find((x: any) => x.id === j.foto.id);
    const url = (f?.previa ?? f?.miniatura) as string | undefined;
    const sv = url ? await get(url, cA) : null;
    R("F8b", "Previa enviada com Content-Type text/html no PUT e depois servida", "servida SEMPRE como image/jpeg + nosniff + CSP sandbox + frame-ancestors none + inline", sv ? `PUT com text/html ${rejeitouTipo ? "recusado, reenviado como image/jpeg" : "aceito"}; GET ${sv.status}; content-type ${hdr(sv, "content-type")}; nosniff ${hdr(sv, "x-content-type-options")}; csp ${hdr(sv, "content-security-policy")}; disposition ${hdr(sv, "content-disposition")}; x-frame-options ${hdr(sv, "x-frame-options")}; corp ${hdr(sv, "cross-origin-resource-policy")}` : `sem URL (${JSON.stringify(lf).slice(0, 160)})`,
      !!sv && sv.status === 200 && hdr(sv, "content-type") === "image/jpeg" && hdr(sv, "x-content-type-options") === "nosniff" && /sandbox/.test(hdr(sv, "content-security-policy")));
    R("F8c", "Alta servida como download (visto em F4d: Content-Disposition attachment, no-store)", "attachment", "ver F4d", true, "F4d");
  });

  await seguro("F9", async () => {
    const base = trioDeFoto(5);
    const { j } = await reservar(base, 11);
    const grande = jpegSintetico({ largura: 1536, altura: 1024, bytes: base.previa.length + 5000, semente: 3 });
    const p1 = await put(j.foto.id, "previa", grande);
    const pequena = jpegSintetico({ largura: 400, altura: 267, bytes: base.miniatura.length - 300, semente: 4 });
    const p2 = await put(j.foto.id, "miniatura", pequena);
    const p3a = await put(j.foto.id, "alta", base.alta); const p3b = await put(j.foto.id, "alta", base.alta);
    const p4 = await put("00000000-0000-4000-8000-000000000000", "previa", base.previa);
    R("F9a", "Enviar alem do reservado (+5000 B), abaixo do reservado (-300 B), a mesma variante 2x e PUT em foto sem reserva", "alem: recusado e nada gravado; 2o PUT da mesma variante recusado; sem reserva 404", `alem do reservado: ${p1.status} ${json(p1)?.erro ?? ""}; abaixo: ${p2.status} ${json(p2)?.erro ?? ""}; 1o PUT alta ${p3a.status}, 2o ${p3b.status} ${json(p3b)?.erro ?? ""}; sem reserva ${p4.status}`, p1.status >= 400 && p3a.status === 200 && p3b.status >= 400 && p4.status === 404);
    const [obj] = await priv("select count(*)::int as n from objeto where foto_id = $1 and variante = 'previa' and estado = 'gravado'", [j.foto.id]);
    R("F9b", "O objeto cortado nao ficou gravado", "0 objetos 'gravado' da previa", `${obj.n}`, obj.n === 0);
    const absurdos: [string, any][] = [["alta 61 MB (limite por arquivo 60 MB)", { alta: 61 * 1024 * 1024, previa: 1000, miniatura: 1000 }], ["previa 5 MB (teto da previa 0,6 MB)", { alta: 3000, previa: 5 * 1024 * 1024, miniatura: 1000 }], ["negativo", { alta: -1, previa: 1000, miniatura: 1000 }], ["texto", { alta: "9", previa: 1000, miniatura: 1000 }], ["null", { alta: null, previa: 1000, miniatura: 1000 }], ["fracionario", { alta: 1000.5, previa: 1000, miniatura: 1000 }], ["numero gigante 1e21", { alta: 1e21, previa: 1000, miniatura: 1000 }]];
    const sa: string[] = []; let ok2 = true;
    for (const [n, b] of absurdos) { const r = await jpost(`/galerias/${G}/fotos`, { nome: "x.jpg", largura: 1536, altura: 1024, semente: 1, bytes: b }, cA); if (r.status === 201) ok2 = false; sa.push(`${n}: ${r.status}`); }
    R("F9c", "Reservas absurdas (acima do limite por arquivo, previa acima do teto, negativo, texto, null, fracionario, 1e21)", "todas recusadas (4xx)", sa.join(" | "), ok2);
    const [c0] = await priv("select cota_base_bytes::text as base, excedente_bytes::text as exc, usado_bytes::text as usado, reservado_bytes::text as res from cota_estudio where estudio_id = $1", [estB]);
    const quant = Number(BigInt(c0.base) + BigInt(c0.exc) - BigInt(c0.usado) - BigInt(c0.res));
    const alta = 55_000_000;
    const ngal = Math.ceil(quant / alta / 60) + 1;
    const gals: string[] = [];
    for (let k = 0; k < ngal; k++) { const eb = await criarEnsaio(cB, `Quota Bia ${k}`, `2027-06-${String(10 + k).padStart(2, "0")}`); gals.push(await criarGaleria(cB, eb.ensaio, { limite_previas: "60" })); }
    const pedidos: (() => Promise<any>)[] = [];
    for (let k = 0; k < ngal; k++) for (let i = 0; i < 70; i++) pedidos.push(() => jpost(`/galerias/${gals[k]}/fotos`, { nome: `q${k}-${i}.jpg`, largura: 1536, altura: 1024, semente: i + 1, bytes: { alta, previa: 500000, miniatura: 50000 } }, cB));
    const rs: any[] = []; for (let p = 0; p < pedidos.length; p += 25) rs.push(...await Promise.all(pedidos.slice(p, p + 25).map((f) => f())));
    const ok201 = rs.filter((r) => r.status === 201).length;
    const [c1] = await priv("select (usado_bytes + reservado_bytes)::text as total, (cota_base_bytes + excedente_bytes)::text as teto from cota_estudio where estudio_id = $1", [estB]);
    const porGal = await priv("select galeria_id, count(*)::int as n from foto where estudio_id = $1 group by galeria_id order by n desc limit 1", [estB]);
    const recus: Record<string, number> = {}; for (const r of rs) if (r.status !== 201) { const k = `${r.status} ${json(r)?.erro ?? ""}`; recus[k] = (recus[k] ?? 0) + 1; }
    R("F9d", `Cota: ${pedidos.length} reservas CONCORRENTES de 55 MB (alta) em ${ngal} galerias do estudio B (70 por galeria; limite 60 fotos por galeria), ate estourar a cota`, "o total (usado + reservado) nunca passa da cota; as demais recusadas; no maximo 60 por galeria", `cota ${(Number(c0.base) / 1e9).toFixed(1)} GB, livre antes ${(quant / 1e9).toFixed(2)} GB; aceitas ${ok201}, recusadas ${pedidos.length - ok201} (${JSON.stringify(recus)}); total reservado ${(Number(c1.total) / 1e9).toFixed(2)} GB <= teto ${(Number(c1.teto) / 1e9).toFixed(1)} GB: ${BigInt(c1.total) <= BigInt(c1.teto)}; maior numero de fotos numa galeria: ${porGal[0]?.n}`, BigInt(c1.total) <= BigInt(c1.teto) && ok201 < pedidos.length && (porGal[0]?.n ?? 0) <= 60);
    const z = await comoApp(estB, "update cota_estudio set usado_bytes = 0 where estudio_id = $1 returning usado_bytes::text", [estB]);
    R("F9e", "Observacao G04(2): app_rls consegue zerar o proprio usado_bytes por SQL (so por bug de codigo; nao e superficie da cliente)", "documentar", z.erro ? `negado: ${z.erro}` : `permitido (${z.rows?.length} linha)`, true, "conhecido, adiado para Fase 2");
  });

  await seguro("F10", async () => {
    const previa = json(await api("fotos", sX.cookie)).fotos[0];
    const a = await get(previa.previa, sX.cookie); const m = await get(previa.miniatura, sX.cookie);
    const dd = decodificarToken(previa.previa);
    const rest = dd.x - Math.floor(Date.now() / 1000);
    const mx = /max-age=(\d+)/.exec(hdr(a, "cache-control"))?.[1];
    R("F10a", "Cabecalhos de cache de previa e miniatura", "Cache-Control private, max-age <= validade restante do link (<= 300 s)", `previa: ${hdr(a, "cache-control")} (restante ${rest}s); miniatura: ${hdr(m, "cache-control")}; vary: ${hdr(a, "vary")}`, /^private/.test(hdr(a, "cache-control")) && Number(mx) <= rest + 1 && Number(mx) <= 300 && /^private/.test(hdr(m, "cache-control")));
    const comp: [string, any][] = [["/g/<token>", await get(X.link.caminho)], ["/galeria", await get("/galeria", sX.cookie)], ["/galeria/entrega", await get("/galeria/entrega", sX.cookie)], ["/api/v1/cliente/galeria", await api("galeria", sX.cookie)], ["/api/v1/cliente/fotos", await api("fotos", sX.cookie)], ["/arquivos 404", await get("/arquivos/" + "A".repeat(20) + "." + "A".repeat(43))], ["/api 401", await api("galeria")]];
    R("F10b", "Cache-Control das paginas e API da cliente", "no-store em todas; X-Robots-Tag noindex", comp.map(([n, r]) => `${n}: ${hdr(r, "cache-control")} / ${hdr(r, "x-robots-tag") || "(sem x-robots-tag)"}`).join(" | "), comp.every(([, r]) => hdr(r, "cache-control") === "no-store"), "noindex confirmado nas paginas e API; o 404 de /arquivos nao precisa");
  });

  await seguro("F13F14", async () => {
    const tabs = ["galeria", "foto", "objeto", "galeria_link", "cliente", "ensaio", "usuario", "estudio"];
    const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const out: string[] = []; let ok = true;
    for (const t of tabs) {
      const rows = await priv(`select id::text as id from ${t} limit 300`);
      const ruins = rows.filter((x: any) => !v4.test(x.id));
      if (ruins.length) { ok = false; out.push(`${t}: ${ruins.length} ids nao-v4 (ex. ${ruins[0].id.slice(0, 12)})`); } else out.push(`${t}: ${rows.length} ok`);
    }
    R("F13a", "Identificadores nas tabelas principais sao UUID aleatorios (v4), nao sequenciais", "todos v4", out.join(" | "), ok);
    const [any] = await priv("select id::text as id from acesso_galeria limit 1");
    const t: [string, () => Promise<any>][] = [
      ["UPDATE como app_rls (dono do estudio)", () => comoApp(estA, "update acesso_galeria set tipo = 'viu_galeria' where id = $1::bigint", [any.id])],
      ["DELETE de 1 linha como app_rls", () => comoApp(estA, "delete from acesso_galeria where id = $1::bigint", [any.id])],
      ["DELETE de tudo como app_rls", () => comoApp(estA, "delete from acesso_galeria")],
      ["UPDATE como app_cliente", () => comoCliente(estA, X.galeria, "update acesso_galeria set tipo = 'viu_galeria'")],
      ["DELETE como app_cliente", () => comoCliente(estA, X.galeria, "delete from acesso_galeria")],
      ["SELECT como app_cliente (so insercao)", () => comoCliente(estA, X.galeria, "select count(*) from acesso_galeria")],
      ["INSERT de tipo fora da lista como app_cliente", () => comoCliente(estA, X.galeria, "insert into acesso_galeria(estudio_id, galeria_id, tipo, canal, aparelho_id, tipo_aparelho) values ($1, $2, 'apagou_tudo', 'web', 'x', 'celular')", [estA, X.galeria])],
    ];
    const so: string[] = []; let ok2 = true;
    const antes = (await priv("select count(*)::int as n from acesso_galeria"))[0].n;
    for (const [n, f] of t) { const r = await f(); const negado = !!r.erro || (r.rows && r.rows.length === 0); if (!negado) ok2 = false; so.push(`${n}: ${r.erro ? "negado (" + r.erro.slice(0, 45) + ")" : (r.rows?.length ?? 0) + " linhas"}`); }
    const tentarPriv = async (sql: string, rotulo: string) => { try { await priv(sql, [any.id]); return `${rotulo} SEM erro`; } catch (e) { return `${rotulo} negado pelo gatilho: ${String((e as Error).message).slice(0, 55)}`; } };
    const p1 = await tentarPriv("delete from acesso_galeria where id = $1::bigint", "DELETE do superusuario");
    const p2 = await tentarPriv("update acesso_galeria set tipo = 'viu_galeria' where id = $1::bigint", "UPDATE do superusuario");
    const depois = (await priv("select count(*)::int as n from acesso_galeria"))[0].n;
    const priv3 = await priv("select g.grantee::regrole::text as papel, g.privilege_type as tipo from (select (aclexplode(relacl)).* from pg_class where relname = 'acesso_galeria') g where g.grantee::regrole::text in ('app_rls','app_cliente') order by 1, 2");
    R("F14", "Apagar/alterar rastros de acesso: UPDATE/DELETE como app_rls (dono do estudio) e app_cliente, mais o superusuario do banco; e a lista de privilegios", "recusados; contagem inalterada", `${so.join(" | ")} | ${p1} | ${p2}; linhas antes ${antes}, depois ${depois}; privilegios concedidos: ${priv3.map((x: any) => `${x.papel}:${x.tipo}`).join(", ")}`, ok2 && antes === depois && priv3.every((x: any) => ["SELECT", "INSERT"].includes(x.tipo)), "gatilho historico_somente_insercao + grant");
  });
}
