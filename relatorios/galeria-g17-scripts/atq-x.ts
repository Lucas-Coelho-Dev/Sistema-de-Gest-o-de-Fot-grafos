import crypto from "node:crypto";
import { R, seguro, raw, post, get, jpost, hdr, abrir, api, apiPost, json, PORTA, origem, FORM, imp, criarEnsaio, criarGaleria, decodificarToken } from "./lib.ts";

export async function rodar(C: any) {
  const { X, Y, Z, cA, cB, sX, sY, sZ, priv, comoApp, comoCliente, estA, estB, estado } = C;
  const { resumoToken } = await imp("src/nucleo/autenticacao.ts");

  await seguro("X1", async () => {
    // funcoes e comandos perigosos como app_cliente (galeria X)
    const q: [string, string][] = [
      ["set_config", "select set_config('app.galeria_id', 'x', true)"], ["login_buscar", "select * from login_buscar('a@b.c')"],
      ["sessao_localizar (painel)", "select * from sessao_localizar('x')"], ["criar sessao de cliente", "select * from sessao_cliente_criar('a','b','c','d','web',60,60,'celular',null)"], ["galeria_link_localizar", "select * from galeria_link_localizar('x')"],
      ["ler usuario", "select count(*) from usuario"], ["ler cliente", "select count(*) from cliente"], ["ler saude", "select count(*) from saude"], ["ler consentimento", "select count(*) from consentimento"], ["ler ensaio", "select count(*) from ensaio"], ["ler auditoria", "select count(*) from auditoria"],
      ["ler cota_estudio", "select count(*) from cota_estudio"], ["ler estudio", "select count(*) from estudio"], ["ler pg_authid", "select count(*) from pg_authid"], ["ler arquivo do servidor", "select pg_read_file('/etc/passwd')"], ["SQL dinamico (query_to_xml)", "select query_to_xml('select 1', true, false, '')"],
      ["criar tabela temporaria", "create temp table t(x int)"], ["criar funcao", "create function f() returns int language sql as 'select 1'"], ["ts_stat com set_config", "select * from ts_stat($$select set_config('app.estudio_id','x',true)::tsvector$$)"],
      ["varredura global de sessoes", "select * from sessao_cliente_varrer_vencidas(10)"], ["estudios com expiracao pendente", "select * from expiracao_estudios_pendentes()"],
    ];
    const sai: string[] = []; let ok = true;
    for (const [n, sql] of q) {
      const r = await comoCliente(estA, X.galeria, sql);
      const negado = !!r.erro || (r.rows !== undefined && (r.rows.length === 0 || (r.rows.length === 1 && Object.values(r.rows[0]).every((v) => v === 0 || v === null))));
      if (!negado) ok = false;
      sai.push(`${n}: ${r.erro ? "negado" : "SEM ERRO (" + JSON.stringify(r.rows).slice(0, 60) + ")"}`);
    }
    // pelo EXECUTOR REAL da aplicacao (protegerExecutor/validarComandoDeDados): comandos de sessao, papel e estrutura
    const ex: [string, string][] = [["SET ROLE", "set role app_rls"], ["RESET ROLE", "reset role"], ["SET SESSION AUTHORIZATION", "set session authorization postgres"], ["set_config", "select set_config('app.galeria_id', 'x', true)"], ["COMMIT", "commit"], ["varios comandos", "select 1; select 2"], ["COPY", "copy foto to stdout"], ["DO", "do $ begin perform 1; end $"], ["CREATE", "create table x(a int)"], ["ALTER ROLE", "alter role app_cliente bypassrls"], ["GRANT", "grant all on foto to app_cliente"], ["with + set_config", "with x as (select set_config('app.estudio_id', 'b', true)) select * from x"]];
    const sx: string[] = []; let okx = true;
    for (const [n, sql] of ex) {
      for (const [papel, f] of [["app_cliente", () => C.banco.comGaleria(estA, X.galeria, (tx: any) => tx.consultar(sql))], ["app_rls", () => C.banco.comEstudio(estA, (tx: any) => tx.consultar(sql))]] as const) {
        try { await f(); okx = false; sx.push(`${n}/${papel}: SEM ERRO`); } catch (e) { sx.push(`${n}/${papel}: recusado`); }
      }
    }
    R("X1b", `Pelo executor REAL da aplicacao (comGaleria e comEstudio): ${ex.length} comandos de papel/sessao/estrutura`, "todos recusados antes de chegar ao banco (lista de comandos permitidos: select/insert/update/delete/with, 1 comando)", sx.join(" | "), okx, "src/nucleo/banco.ts validarComandoDeDados (+ revogacoes 0003-0005, 0020)");
    R("X1", `Como app_cliente (galeria X): ${q.length} comandos fora do papel (trocar de papel, set_config, login, criar sessao, ler usuario/cliente/saude/consentimento/ensaio/auditoria/cota, pg_read_file, SQL dinamico, criar objetos, varreduras globais)`, "todos negados (permission denied) ou sem dados", sai.join(" | "), ok, "ajuste QA 4 (secao 11): revogacoes da 0020");
  });

  await seguro("X2", async () => {
    // RSK-0021: funcoes SECURITY DEFINER chamaveis pelo app_rls (estudio A) com identificadores de B
    const hZ = await resumoToken(sZ.cookie.split("=")[1]);
    const loc = await comoApp(estA, "select estudio_id, galeria_id from sessao_cliente_localizar($1)", [hZ]);
    const [antesZ] = await priv("select count(*)::int as n from sessao_cliente where id = $1", [hZ]);
    const apiAntes = (await api("galeria", sZ.cookie)).status;
    const enc = await comoApp(estA, "select sessao_cliente_encerrar($1) as ok", [hZ]);
    const apiDepois = (await api("galeria", sZ.cookie)).status;
    const varr = await comoApp(estA, "select * from expiracao_estudios_pendentes()");
    R("X2", "RSK-0021 (status): dentro de comEstudio(A), usar as funcoes SECURITY DEFINER com o resumo da sessao de B (o atacante precisa do segredo de 256 bits)", "documentar: sem o resumo secreto nada acontece; com ele, a funcao age sem filtrar por estudio (risco aceito, baixa probabilidade)", `localizar(resumo de B) como app_rls de A: ${loc.erro ?? JSON.stringify(loc.rows)}; encerrar: ${enc.erro ?? JSON.stringify(enc.rows)}; API de B antes ${apiAntes} -> depois ${apiDepois}; varredura global de estudios pendentes: ${varr.erro ?? varr.rows!.length + " linhas (so IDs)"}`, true, "RSK-0021 CONTINUA ABERTO (baixo): so com o resumo secreto; filtro por estudio ainda nao existe");
    // sem o resumo: um id adivinhado
    const adivinha = await comoApp(estA, "select estudio_id from sessao_cliente_localizar($1)", [crypto.randomBytes(32).toString("hex")]);
    R("X2b", "Mesma funcao com um resumo ADIVINHADO", "0 linhas", `${adivinha.erro ?? adivinha.rows!.length + " linhas"}`, (adivinha.rows?.length ?? 0) === 0);
    // revogacao do link nao esta na politica RLS do app_cliente
    const E = await C.nova(cA, "Xuxa Revog", "2027-07-01", 1, {}, 2000);
    await post(`/galerias/${E.galeria}/link/revogar`, {}, cA);
    const r = await comoCliente(estA, E.galeria, "select count(*)::int as n from foto where galeria_id = $1", [E.galeria]);
    R("X2c", "RSK-0021 (2o ponto): com o link REVOGADO, o app_cliente ainda ve as fotos pela RLS? (a revogacao e conferida pela camada de aplicacao e por /arquivos)", "documentar", `app_cliente com GUC da galeria revogada ve ${r.rows?.[0]?.n} foto(s) (a camada de aplicacao recusa: L4a/L4b)`, true, "RSK-0021 aberto: decidir se a revogacao entra na politica (TSK-0036)");
  });

  await seguro("X3", async () => {
    const E = await C.nova(cA, "Xena Eventos", "2027-07-02", 3, {}, 2100);
    const s = await abrir(E.link);
    const f0 = E.fotos[0].fotoId;
    const t: [string, any][] = [
      ["print_detectado", await apiPost("eventos", { tipo: "print_detectado" }, s.cookie)], ["gravacao_detectada", await apiPost("eventos", { tipo: "gravacao_detectada" }, s.cookie)],
      ["tipo inventado", await apiPost("eventos", { tipo: "apagou_tudo" }, s.cookie)], ["canal no corpo", await apiPost("eventos", { tipo: "viu_galeria", canal: "app_android" }, s.cookie)], ["aparelho_id no corpo", await apiPost("eventos", { tipo: "viu_galeria", aparelho_id: "x" }, s.cookie)],
      ["tipo_aparelho no corpo", await apiPost("eventos", { tipo: "viu_galeria", tipo_aparelho: "computador" }, s.cookie)], ["galeria_id no corpo", await apiPost("eventos", { tipo: "viu_galeria", galeria_id: Z.galeria }, s.cookie)], ["estudio_id no corpo", await apiPost("eventos", { tipo: "viu_galeria", estudio_id: estB }, s.cookie)],
      ["abriu_foto sem foto", await apiPost("eventos", { tipo: "abriu_foto" }, s.cookie)], ["viu_galeria com foto", await apiPost("eventos", { tipo: "viu_galeria", foto_id: f0 }, s.cookie)], ["__proto__", await apiPost("eventos", JSON.parse('{"__proto__":{"canal":"app_ios"},"tipo":"viu_galeria"}'), s.cookie)],
    ];
    const mal = t.filter(([, r]) => r.status < 400).map(([n]) => n);
    const [c] = await priv("select count(*)::int as n from acesso_galeria where galeria_id = $1 and tipo in ('print_detectado','gravacao_detectada')", [E.galeria]);
    const [cn] = await priv("select count(*)::int as n from acesso_galeria where galeria_id = $1 and canal <> 'web'", [E.galeria]);
    R("X3", "Item 7 da secao 11: /eventos recusa print/gravacao (so do app), campos de identidade no corpo (canal, aparelho, tipo_aparelho, galeria_id, estudio_id), __proto__, abriu_foto sem foto", "todos 4xx; nada gravado com canal diferente de web", `${t.map(([n, r]) => `${n}:${r.status}`).join(" | ")}; aceitos indevidamente: ${mal.join(",") || "nenhum"}; gravados print/gravacao: ${c.n}; canal != web: ${cn.n}`, mal.length === 0 && c.n === 0 && cn.n === 0, "atencao: __proto__ via JSON.stringify do objeto; ver detalhes");
    // limite de eventos
    let ultimo = 0; let n429 = 0;
    for (let i = 0; i < 140; i++) { const r = await apiPost("eventos", { tipo: "viu_galeria" }, s.cookie); ultimo = r.status; if (r.status === 429) { n429++; break; } }
    R("X3b", "Limite de eventos por sessao (120 em 10 min): 140 eventos seguidos", "429 com Retry-After antes de 140", `429 em: ${n429 ? "sim" : "nao"} (ultimo ${ultimo})`, n429 > 0);
    // favoritos: limite; selecao imutavel
    const s2 = await abrir((await (await import("./lib.ts")).gerarLink(cA, E.galeria)));
    const ids = E.fotos.map((f: any) => f.fotoId);
    const f1 = await apiPost("favoritos", { foto_id: ids[0], favorita: true }, s2.cookie);
    const f1b = await apiPost("favoritos", { foto_id: ids[0], favorita: true }, s2.cookie);
    const sel = await apiPost("selecao", {}, s2.cookie);
    const f2 = await apiPost("favoritos", { foto_id: ids[1], favorita: true }, s2.cookie);
    const f3 = await apiPost("favoritos", { foto_id: ids[0], favorita: false }, s2.cookie);
    const sel2 = await apiPost("selecao", {}, s2.cookie);
    const up = await comoApp(estA, "update selecao_envio set total = 99 where galeria_id = $1 returning total", [E.galeria]);
    const [{ total }] = await priv("select total from selecao_envio where galeria_id = $1", [E.galeria]);
    R("X3c", "Selecao enviada e IMUTAVEL: favoritar depois, desfavoritar, enviar de novo, e UPDATE direto como app_rls", "favoritar 409, desfavoritar 409, reenvio 409, UPDATE negado ou sem efeito; total continua 1", `favoritar ${f1.status}/${f1b.status} (idempotente); enviar ${sel.status}; depois: favoritar ${f2.status}, desfavoritar ${f3.status}, reenviar ${sel2.status}; UPDATE direto: ${up.erro ? "negado: " + up.erro.slice(0, 50) : up.rows!.length + " linhas"}; total no banco: ${total}`, sel.status === 201 && f2.status === 409 && f3.status === 409 && sel2.status === 409 && Number(total) === 1);
  });

  await seguro("X4", async () => {
    const E = await C.nova(cA, "Xandra Ver", "2027-07-03", 2, {}, 2200);
    const cont = async () => (await priv("select (select count(*) from galeria_link where galeria_id = $1)::int as l, (select count(*) from sessao_cliente where galeria_id = $1)::int as s, (select count(*) from acesso_galeria where galeria_id = $1)::int as a", [E.galeria]))[0];
    const antes = await cont();
    const v1 = await get(`/galerias/${E.galeria}/ver`, cA); const v2 = await get(`/galerias/${E.galeria}/ver/fotos`, cA);
    const lista = JSON.parse(v2.texto).fotos ?? [];
    const imgs = await Promise.all(lista.slice(0, 2).map((f: any) => get(f.previa, cA)));
    const depois = await cont();
    R("X4", "Item 9 da secao 11: 'Ver como a cliente' (pagina + JSON + imagens) nao cria link, sessao de cliente nem registro de acesso", "contagens iguais antes e depois; imagens abrem so para a fotografa", `antes ${JSON.stringify(antes)} -> depois ${JSON.stringify(depois)}; pagina ${v1.status}, json ${v2.status}, imagens ${imgs.map((i: any) => i.status).join("/")}; imagem da previa com cookie de B: ${(await get(lista[0].previa, cB)).status}; sem cookie: ${(await get(lista[0].previa)).status}`, JSON.stringify(antes) === JSON.stringify(depois) && v1.status === 200 && imgs.every((i: any) => i.status === 200));
    await post(`/galerias/${E.galeria}/despublicar`, {}, cA);
    const dep = await Promise.all([get(`/galerias/${E.galeria}/ver/fotos`, cA), get(lista[0].previa, cA)]);
    R("X4b", "Despublicar com 'ver como a cliente' aberto: URL de imagem ja emitida e a lista", "recusadas na proxima chamada", `lista ${dep[0].status}; imagem ja emitida ${dep[1].status}`, dep[1].status === 404 && dep[0].status !== 200);
  });

  await seguro("X5", async () => {
    // XSS: titulo, nome_exibicao e texto_marca hostis
    const ataque = `<script>alert("t")</script><img src=x onerror=alert("i")>"'&<svg/onload=alert(1)>`;
    const e = await criarEnsaio(cA, "Xavier Xss", "2027-07-04");
    const G = await criarGaleria(cA, e.ensaio, { titulo: ataque, texto_marca: ataque.slice(0, 60) });
    const { trioDeFoto } = await imp("test/jpeg-sintetico.ts");
    const t = trioDeFoto(77);
    const r = await jpost(`/galerias/${G}/fotos`, { nome: `${ataque.slice(0, 100)}.jpg`, largura: t.largura, altura: t.altura, semente: 77, bytes: { alta: t.alta.length, previa: t.previa.length, miniatura: t.miniatura.length } }, cA);
    const j = json(r);
    let f = j?.foto?.id as string | undefined;
    if (f) { for (const v of ["alta", "previa", "miniatura"]) await raw(PORTA, "PUT", `/galerias/${G}/fotos/${f}/${v}`, { cookie: cA, origin: origem(), headers: { "content-type": "image/jpeg" }, body: Buffer.from((t as any)[v]) }); await jpost(`/galerias/${G}/fotos/${f}/concluir`, "{}", cA); }
    await post(`/galerias/${G}/publicar`, { confirmar_nome: "Xavier Xss" }, cA);
    const lk = await (await import("./lib.ts")).gerarLink(cA, G);
    const s = await abrir(lk);
    const paginas: [string, any][] = [["/galerias (lista)", await get("/galerias", cA)], ["ficha da galeria", await get(`/galerias/${G}`, cA)], ["editar", await get(`/galerias/${G}/editar`, cA)], ["ver como a cliente", await get(`/galerias/${G}/ver`, cA)], ["entrega", await get(`/galerias/${G}/entrega`, cA)], ["link", await get(`/galerias/${G}/link`, cA)], ["protecao", await get(`/galerias/${G}/protecao`, cA)], ["acessos", await get(`/galerias/${G}/acessos`, cA)], ["/galeria (cliente)", await get("/galeria", s.cookie)], ["/galeria/entrega", await get("/galeria/entrega", s.cookie)], ["inicio", await get("/inicio", cA)], ["agenda", await get("/agenda?visao=mes&data=2027-07-04", cA)]];
    const perigosos = /<script>alert\("t"\)|<img src=x onerror|<svg\/onload/i;
    const crus = paginas.filter(([, p]) => perigosos.test(p.texto)).map(([n]) => n);
    const apis = [await api("galeria", s.cookie), await api("fotos", s.cookie)];
    const jsonOk = apis.every((a) => /application\/json/.test(hdr(a, "content-type")) && hdr(a, "x-content-type-options") === "nosniff");
    const srcJs = await imp("src/web/galeria-cliente-js.ts");
    const todoJs = JSON.stringify(Object.values(srcJs).map(String));
    const usaInner = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(todoJs);
    R("X5", "XSS: titulo, texto_marca e nome da foto com <script>, <img onerror>, <svg onload>, aspas e &", "nenhuma pagina (12 do painel e da cliente) traz o HTML hostil sem escape; API e JSON com nosniff; JS da cliente sem innerHTML/eval", `paginas com HTML hostil cru: ${crus.join(", ") || "nenhuma"} (de ${paginas.length}); API JSON+nosniff: ${jsonOk}; galeria-cliente-js usa innerHTML/eval: ${usaInner}; reserva da foto com nome hostil: ${r.status}`, crus.length === 0 && jsonOk && !usaInner, "ver tambem o teste em navegador real (dialogos) no roteiro");
    // Content-Disposition com nome hostil e CRLF
    const nomes = ['a"b\r\nSet-Cookie: x=1.jpg', "../../x.jpg", "\u202Egpj.exe", "con.jpg", "a".repeat(300) + ".jpg"];
    const sai: string[] = []; let ok = true;
    const { nomeDeDownload, dispositionDeDownload } = await imp("src/web/arquivos.ts");
    for (const n of nomes) { const d = dispositionDeDownload(n); if (/[\r\n]/.test(d) || /["']{2}/.test(d.replace(/filename="[^"]*"/, "").replace(/filename\*=UTF-8''[^;]*/, ""))) ok = false; sai.push(JSON.stringify(n).slice(0, 24) + " -> " + d.slice(0, 70)); }
    R("X5b", "Content-Disposition com nome hostil (aspas + CRLF + Set-Cookie, ../, RLO, nome reservado do Windows, 300 caracteres)", "sem CR/LF, sem injecao, ascii de reserva + filename* codificado", sai.join(" | "), ok);
  });
}
