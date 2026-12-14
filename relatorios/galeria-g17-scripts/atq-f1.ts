import crypto from "node:crypto";
import { R, seguro, raw, post, get, hdr, setCookies, sha, abrir, api, apiPost, json, PORTA, origem, FORM, imp, decodificarToken } from "./lib.ts";

export async function rodar(C: any) {
  const { X, Y, Z, cA, cB, sX, sY, sZ, priv, estado } = C;
  const urls = json(await api("fotos", sX.cookie)).fotos as any[];
  const previa = urls[0].previa as string;
  const miniatura = urls[0].miniatura as string;
  const objs = await priv("select id, variante, galeria_id from objeto where galeria_id = $1", [X.galeria]);

  await seguro("F1", async () => {
    const o = objs[0].id as string;
    const caminhos = [`/.dados/objetos/${o.slice(0, 2)}/${o}.bin`, `/.dados/objetos/${o}`, `/objetos/${o}`, `/objetos/${o.slice(0, 2)}/${o}.bin`, `/.dados/banco/PG_VERSION`, `/.dados`, `/banco`, `/data`,
      `/arquivos/${o}`, `/arquivos/${o}.jpg`, `/arquivos/${o}.bin`, `/files/${o}`, `/fotos/${o}`, `/galerias/${X.galeria}/objetos/${o}`, `/.env`, `/.git/config`, `/package.json`, `/src/web/arquivos.ts`, `/migracoes/0001_papel_app.sql`,
      `/relatorios/galeria.md`, `/node_modules/@electric-sql/pglite/package.json`, `/assets/../.dados/banco/PG_VERSION`, `/assets/%2e%2e/.dados/PG_VERSION`, `/assets/fontes/..%2f..%2f.env`, `/provas/p0b`, `/provas/p0b/imagens/001`, `/exemplo/../.env`];
    const sai: string[] = []; let ok = true;
    for (const c of caminhos) {
      const r = await raw(PORTA, "GET", c, { cookie: `${sX.cookie}; ${cA}` });
      const bom = [404, 301, 303, 400].includes(r.status) && !/image\/jpeg/.test(hdr(r, "content-type")) && r.body.length < 3000;
      if (!bom) ok = false;
      sai.push(`${c.length > 60 ? c.slice(0, 57) + "..." : c} -> ${r.status}`);
    }
    R("F1", `Acesso direto a arquivo sem link: ${caminhos.length} caminhos conhecidos (pasta de objetos, banco, .env, .git, fontes, relatorios, travessias em /assets) com cookie da cliente E da fotografa`, "404 (ou redirecionamento ao login); nenhum devolve imagem ou arquivo; unica porta = /arquivos/<token assinado>", sai.join(" | "), ok, "src/web/registro-rotas.ts (lista fechada de rotas); /arquivos exige token HMAC");
    const [a, b] = [await raw(PORTA, "GET", `/foo-desconhecida`, {}), await raw(PORTA, "GET", `/galeria/nao-existe`, {})];
    R("F1b", "PENDENCIA G17 (6): sub-rota desconhecida da galeria/API (ex.: /galeria/nao-existe, /api/v1/cliente/a/b, /arquivos/x) e rota qualquer desconhecida", "documentar o formato: 404", `/foo-desconhecida: ${a.status} ${hdr(a, "content-type")} "${a.texto.slice(0, 40)}"; /galeria/nao-existe: ${b.status} ${hdr(b, "content-type")} "${b.texto.slice(0, 40)}"; /api/v1/cliente/a/b: ${(await raw(PORTA, "GET", "/api/v1/cliente/a/b", { cookie: sX.cookie })).status} ${hdr(await raw(PORTA, "GET", "/api/v1/cliente/a/b", { cookie: sX.cookie }), "content-type")}`, true, "achado baixo conhecido (formato do 404)");
  });

  await seguro("F2", async () => {
    const ctl = await get(previa, sX.cookie);
    R("F2a", "Controle: URL assinada de previa da galeria X com o cookie de X", "200 image/jpeg", `${ctl.status} ${hdr(ctl, "content-type")} ${ctl.body.length}B`, ctl.status === 200 && /image\/jpeg/.test(hdr(ctl, "content-type")));
    const [dados, mac] = previa.replace("/arquivos/", "").split(".");
    const troca = (s: string, i: number) => s.slice(0, i) + (s[i] === "A" ? "B" : "A") + s.slice(i + 1);
    const alvos: Record<string, string> = {
      "1 caractere no inicio dos dados": `${troca(dados, 0)}.${mac}`, "1 caractere no meio dos dados": `${troca(dados, Math.floor(dados.length / 2))}.${mac}`, "1 caractere no fim dos dados": `${troca(dados, dados.length - 2)}.${mac}`,
      "1 caractere no inicio do MAC": `${dados}.${troca(mac, 0)}`, "1 caractere no meio do MAC": `${dados}.${troca(mac, 20)}`, "1 caractere no fim do MAC": `${dados}.${troca(mac, mac.length - 1)}`,
      "MAC de outro token (miniatura)": `${dados}.${miniatura.split(".")[1]}`, "dados de outro token com o MAC deste": `${miniatura.split(".")[0].replace("/arquivos/", "")}.${mac}`,
      "sem MAC (so dados)": dados, "dois pontos": `${dados}.${mac}.${mac}`, "MAC de zeros": `${dados}.${"A".repeat(43)}`,
    };
    const sai: string[] = []; let ok = true;
    for (const [n, t] of Object.entries(alvos)) {
      const r = await get(`/arquivos/${t}`, sX.cookie);
      if (r.status !== 404 || r.body.length > 100) ok = false; sai.push(`${n}: ${r.status}`);
    }
    R("F2b", "Adulteracao do token: 1 caractere em varias posicoes dos dados e do MAC, MAC trocado, sem MAC, MAC extra, zeros", "404 em todos (HMAC-SHA256 com crypto.subtle.verify)", sai.join(" | "), ok);
    // vencido (relogio do servidor adiantado 10 minutos; validade = 300 s)
    estado.offsetMs = 10 * 60_000;
    const venc = await get(previa, sX.cookie);
    estado.offsetMs = 0;
    const volta = await get(previa, sX.cookie);
    R("F2c", "Link vencido: relogio do servidor adiantado 10 min (validade do link = 5 min) e depois restaurado", "404 com o relogio adiantado; 200 quando volta (prova que foi o prazo)", `adiantado: ${venc.status}; restaurado: ${volta.status}`, venc.status === 404 && volta.status === 200);
    const outra = await get(previa, sY.cookie);
    const semCookie = await get(previa);
    const fot = await get(previa, cA);
    R("F2d", "Trocar o cookie: URL de X com a sessao da cliente Y, sem cookie, e com o cookie da fotografa", "404 nos tres (vinculo HMAC com a sessao)", `Y: ${outra.status}; sem cookie: ${semCookie.status}; fotografa: ${fot.status}`, outra.status === 404 && semCookie.status === 404 && fot.status === 404);
    const lf = JSON.parse((await get(`/galerias/${X.galeria}/fotos`, cA)).texto);
    const urlFot = (lf.fotos?.[0]?.miniatura ?? lf.fotos?.[0]?.previa) as string;
    const dentro = await get(urlFot, cA);
    const deB = await get(urlFot, cB);
    const dados2 = decodificarToken(urlFot);
    R("F2e", "Trocar o estudio: URL emitida para a fotografa de A (galeria X) apresentada com o cookie da fotografa de B (e controle com A)", "A: 200; B: 404", `controle A: ${dentro.status}; B: ${deB.status}; token (nao secreto) traz: estudio, galeria, objeto, variante, validade, tipo e vinculo = ${Object.keys(dados2).join(",")}`, dentro.status === 200 && deB.status === 404);
    const doZ = json(await api("fotos", sZ.cookie)).fotos[0].previa as string;
    const zComX = await get(doZ, sX.cookie); const zComA = await get(doZ, cA);
    R("F2f", "URL da galeria de B (estudio B) apresentada com cookie da cliente de A e da fotografa de A", "404", `${zComX.status} / ${zComA.status}`, zComX.status === 404 && zComA.status === 404);
    // reuso (replay) no prazo: permitido por desenho; a mesma sessao
    const r1 = await get(previa, sX.cookie); const r2 = await get(previa, sX.cookie);
    R("F2g", "Reuso da mesma URL pela MESMA sessao dentro do prazo de 5 min", "permitido (link nao e de uso unico; vinculado a sessao e a validade curta); documentado", `${r1.status}/${r2.status}`, r1.status === 200 && r2.status === 200, "por desenho: cache do navegador");
    // mesma galeria, OUTRA sessao (outro aparelho do mesmo link; e a copia do link para outro aparelho)
    const sX2 = await abrir(X.link);
    const emOutroAparelho = await get(previa, sX2.cookie);
    const antigoAinda = await get(previa, sX.cookie);
    const cA2 = await C.relogarA();
    const urlF = (JSON.parse((await get(`/galerias/${X.galeria}/fotos`, cA)).texto).fotos[0].miniatura) as string;
    const f1 = await get(urlF, cA); const f2 = await get(urlF, cA2);
    R("F2i", "Vinculo com a SESSAO: URL de previa emitida para a sessao 1 da cliente de X usada pela sessao 2 (outro aparelho, MESMA galeria e MESMO link); e URL da fotografa emitida para o login 1 usada no login 2 (mesmo usuario)", "404 na outra sessao; 200 na dona (o link copiado para outro aparelho nao abre)", `cliente: sessao 2 -> ${emOutroAparelho.status}, sessao 1 -> ${antigoAinda.status}; fotografa: login 1 -> ${f1.status}, login 2 -> ${f2.status}`, sX2.status === 303 && emOutroAparelho.status === 404 && antigoAinda.status === 200 && f1.status === 200 && f2.status === 404, "src/nucleo/links-assinados.ts vinculoConfere");
    // metodo
    const h = await raw(PORTA, "HEAD", previa, { cookie: sX.cookie }); const pt = await raw(PORTA, "POST", previa, { cookie: sX.cookie, origin: origem() }); const rg = await get(previa, sX.cookie, { range: "bytes=0-9" });
    R("F2h", "Metodos e Range em /arquivos: HEAD, POST, Range", "HEAD 200 sem corpo; POST 405; Range ignorado (accept-ranges none, 200 completo)", `HEAD ${h.status} (${h.body.length}B); POST ${pt.status}; Range ${rg.status} ${rg.body.length}B accept-ranges ${hdr(rg, "accept-ranges")}`, h.status === 200 && h.body.length === 0 && pt.status === 405 && rg.status === 200 && hdr(rg, "accept-ranges") === "none");
  });

  await seguro("F3", async () => {
    const o = objs[0].id as string;
    const mac43 = "A".repeat(43);
    const formas: string[] = [
      `/arquivos/..%2f..%2f.dados%2fobjetos%2f${o}.${mac43}`, `/arquivos/../../.dados/objetos/${o}.${mac43}`, `/arquivos/%2e%2e/%2e%2e/${o}.${mac43}`, `/arquivos/..%5c..%5c${o}.${mac43}`,
      `/arquivos/C:%5cWindows%5cwin.ini.${mac43}`, `/arquivos/CON.${mac43}`, `/arquivos/NUL.${mac43}`, `/arquivos/${o}::$DATA.${mac43}`, `/arquivos/%252e%252e%252f${o}.${mac43}`,
      `/arquivos/${o}%00.jpg.${mac43}`, `/arquivos/${o}.${mac43}`, `/arquivos/.${mac43}`, `/arquivos/${"A".repeat(2001)}.${mac43}`, `/arquivos//${o}.${mac43}`, `/arquivos/${o}.jpg`, `/arquivos/..`, `/arquivos/%2e%2e`,
      `/arquivos/${Buffer.from(JSON.stringify({ v: 1, e: "..", g: "..", o: "../../x", r: "alta", x: 9999999999, t: "c", s: "AAAA" })).toString("base64url")}.${mac43}`,
    ];
    const sai: string[] = []; let ok = true;
    for (const c of formas) { const r = await raw(PORTA, "GET", c, { cookie: sX.cookie }); const colapsada = (c === "/arquivos/.." || c === "/arquivos/%2e%2e") && r.status === 303 && hdr(r, "location") === "/inicio"; if ((r.status !== 404 || r.body.length > 100) && !colapsada) ok = false; sai.push(`${c.replace(o, "<obj>").slice(0, 70)} -> ${r.status}${colapsada ? " (o proprio navegador/URL padrao colapsa .. para /, que redireciona ao painel; nao e arquivo)" : ""}`); }
    R("F3a", `Travessia de pastas pela rota /arquivos: ${formas.length} formas (../, %2e%2e, %5c, C:\\, CON, NUL, ::$DATA, dupla codificacao, NUL %00, 2001 car., token com e/g/o maliciosos)`, "404 sempre", sai.join(" | "), ok);
    // camada de armazenamento diretamente (chave maliciosa)
    const { ArmazenamentoPasta } = await imp("src/adaptadores/local/armazenamento-pasta.ts");
    const arm = new ArmazenamentoPasta(`${C.PASTA}/objetos-teste-f3`);
    const chaves = ["../../x", "..\\..\\x", "C:\\Windows\\win.ini", "CON", "NUL", `${o}::$DATA`, `${o}\u0000.jpg`, `%2e%2e%2f${o}`, `${o.toUpperCase()}`, `${o} `, "", "a".repeat(300), `${o}/../${o}`, `/etc/passwd`];
    const res: string[] = []; let ok2 = true;
    for (const k of chaves) {
      try { await arm.ler(k); res.push(`ler(${JSON.stringify(k).slice(0, 25)}) -> SEM ERRO`); ok2 = false; } catch (e) { res.push(`ler(${JSON.stringify(k).slice(0, 25)}) -> ${(e as any).codigo ?? (e as Error).name}`); }
      try { arm.caminhoDe(k); ok2 = false; } catch { /* esperado */ }
    }
    R("F3b", "Camada de armazenamento (ArmazenamentoPasta.ler/caminhoDe) chamada DIRETAMENTE com 14 chaves maliciosas", "todas lancam chave_invalida; nenhum caminho e montado", res.join(" | "), ok2);
    // rotas do painel com id malformado/travessia
    const painel = [`/galerias/..%2f..%2fx`, `/galerias/${X.galeria}/fotos/..%2f..%2fx/alta`, `/galerias/${X.galeria}/fotos/${"1".repeat(36)}/alta`, `/galerias/${X.galeria}%00`, `/galerias/${X.galeria}/../${Z.galeria}`];
    const sp: string[] = []; let ok3 = true;
    for (const c of painel) { const r = await get(c, cA); if (![404, 400, 303, 405].includes(r.status) || r.body.length > 3000 && r.status === 200) ok3 = false; sp.push(`${c.slice(0, 60)} -> ${r.status}`); }
    R("F3c", "Painel: ids malformados e travessia em /galerias/<id>/fotos/<id>/<variante>", "404/400/303; nunca conteudo", sp.join(" | "), ok3);
  });
}
