import crypto from "node:crypto";
import { R, seguro, raw, post, get, hdr, setCookies, abrir, api, apiPost, PORTA, origem, FORM, imp } from "./lib.ts";

export async function rodar(C: any) {
  const { cA, priv } = C;
  await seguro("L7", async () => {
    const reg = await imp("src/web/registro-rotas.ts");
    const e = await C.nova(cA, "Lorena Sete", "2027-04-14", 1, {}, 700);
    const s = await abrir(e.link);
    const exemplos: Record<string, string[]> = {
      auth: ["/", "/entrar", "/sair"], inicio: ["/inicio"], auditoria: ["/auditoria"], mensagens: [`/ensaios/${e.ensaio}/mensagem/confirmar`, `/ensaios/${e.ensaio}/mensagem/lembrar`],
      configuracao: ["/configuracoes"], clientes: ["/clientes", "/clientes/novo", `/clientes/${e.cliente}`, `/clientes/${e.cliente}/editar`, `/clientes/${e.cliente}/arquivar`], sensivel: [`/clientes/${e.cliente}/saude`, `/clientes/${e.cliente}/consentimentos`],
      ensaios: ["/ensaios/novo", `/ensaios/${e.ensaio}`, `/ensaios/${e.ensaio}/status`, `/ensaios/${e.ensaio}/remarcar`], agenda: ["/agenda"],
      galerias: ["/galerias", "/galerias/nova", `/galerias/${e.galeria}`, ...["editar", "publicar", "despublicar", "excluir", "entrega/liberar", "entrega/prorrogar", "entrega/marcar", "entrega", "ver/fotos", "ver", "link/revogar", "link", "selecao/exportar", "selecao", "acessos", "protecao"].map((x) => `/galerias/${e.galeria}/${x}`)],
      fotos: [`/galerias/${e.galeria}/fotos`, `/galerias/${e.galeria}/fotos/${e.fotos[0].fotoId}`, ...["alta", "previa", "miniatura", "concluir", "falhar", "substituir-alta", "alta-nova", "cancelar-substituicao", "excluir"].map((x) => `/galerias/${e.galeria}/fotos/${e.fotos[0].fotoId}/${x}`)],
    };
    const rotasApp = reg.REGISTRO_ROTAS.filter((r: any) => r.grupo === "app");
    const linhas: string[] = []; let falhas = 0; let total = 0;
    for (const r of rotasApp) {
      const lista = exemplos[r.id] ?? [];
      if (lista.length === 0) { linhas.push(`${r.id}: SEM EXEMPLO`); falhas++; continue; }
      for (const c of lista) {
        for (const metodo of ["GET", "POST", "PUT"]) {
          if (r.id === "auth" && c === "/entrar" && metodo === "POST") continue;
          const resp = metodo === "GET" ? await get(c, s.cookie) : await raw(PORTA, metodo, c, { cookie: s.cookie, origin: origem(), headers: { "content-type": FORM }, body: "" });
          total++;
          const loc = hdr(resp, "location");
          const especial = (c === "/" && resp.status === 303 && loc === "/inicio") || (c === "/sair" && metodo === "GET" && resp.status === 200 && !/Alzira|Larissa|Lorena/.test(resp.texto));
          const negado = especial || ((resp.status === 303 || resp.status === 302) && /^\/entrar/.test(loc)) || [401, 403, 404, 405].includes(resp.status) || ((c === "/" || c === "/entrar") && resp.status === 200 && /Entrar/.test(resp.texto) && !/Alzira|Larissa|Lorena/.test(resp.texto));
          if (!negado) { falhas++; linhas.push(`${metodo} ${c} -> ${resp.status} ${loc}`); }
        }
      }
    }
    R("L7a", `Sessao da CLIENTE em TODAS as ${rotasApp.length} rotas do grupo app do registro (GET, POST e PUT; ${total} pedidos)`, "toda rota do painel manda ao login (303 /entrar) ou recusa; nenhuma abre", falhas === 0 ? `${total} pedidos, 0 aberturas indevidas` : `${falhas} falhas: ${linhas.join(" | ")}`, falhas === 0);
    const rotasCli = ["/galeria", "/galeria/entrega", "/api/v1/cliente", "/api/v1/cliente/galeria", "/api/v1/cliente/fotos", "/api/v1/cliente/favoritos", "/api/v1/cliente/selecao", "/api/v1/cliente/entrega"];
    const sai: string[] = []; let okF = true;
    for (const c of rotasCli) {
      const r = await get(c, cA);
      if (!(r.status === 401 || r.status === 404)) okF = false;
      sai.push(`${c} -> ${r.status}`);
    }
    const posts = [await apiPost("favoritos", { foto_id: e.fotos[0].fotoId, favorita: true }, cA), await apiPost("selecao", {}, cA), await apiPost("eventos", { tipo: "viu_galeria" }, cA), await apiPost("entrega", { foto_id: e.fotos[0].fotoId }, cA)];
    const gl = await get(e.link.caminho, cA);
    R("L7b", "Cookie da FOTOGRAFA (sem link) em todas as rotas do grupo cliente (paginas e API GET/POST); /g/<token> com cookie da fotografa", "recusado (401); /g/<token> so mostra a pagina do link, sem criar sessao", `${sai.join("; ")}; POST: ${posts.map((p) => p.status).join("/")}; /g com cookie da fotografa: ${gl.status}, set-cookie ${setCookies(gl).length}`, okF && posts.every((p) => p.status === 401) && gl.status === 200 && setCookies(gl).length === 0);
    // /arquivos: link da cliente com cookie da fotografa e link da fotografa com cookie da cliente
    const f = JSON.parse((await api("fotos", s.cookie)).texto);
    const urlCli = f.fotos[0].previa;
    const comFot = await get(urlCli, cA);
    const lf = JSON.parse((await get(`/galerias/${e.galeria}/fotos`, cA)).texto);
    const urlFot = (lf.fotos?.[0]?.miniatura ?? lf.fotos?.[0]?.previa) as string | undefined;
    const comCli = urlFot ? await get(urlFot, s.cookie) : null;
    R("L7c", "/arquivos: URL emitida para a CLIENTE apresentada com o cookie da FOTOGRAFA, e URL emitida para a FOTOGRAFA com o cookie da CLIENTE", "404 nos dois (vinculo do token e a sessao do tipo certo)", `cliente->fotografa: ${comFot.status}; fotografa->cliente: ${comCli ? comCli.status : "(sem URL na lista)"}`, comFot.status === 404 && (comCli === null || comCli.status === 404));
  });

  await seguro("L8", async () => {
    const e = await C.nova(cA, "Lourdes Oito", "2027-04-15", 1, {}, 800);
    const rs = await Promise.all(Array.from({ length: 40 }, () => abrir(e.link, { codigo: "999999" })));
    const cont: Record<number, number> = {}; for (const r of rs) cont[r.status] = (cont[r.status] ?? 0) + 1;
    const [lk] = await priv("select tentativas_codigo, bloqueios_total from galeria_link where galeria_id = $1 order by criado_em desc limit 1", [e.galeria]);
    const [{ n: errados }] = await priv("select count(*)::int as n from acesso_galeria where galeria_id = $1 and tipo = 'codigo_errado'", [e.galeria]);
    R("L8a", "Forca bruta concorrente: 40 POSTs errados ao mesmo tempo no mesmo link (contagem atomica?)", "4x401 + 1x429 (bloqueou) e os outros 35 x 429 (ja bloqueado); nenhum 303", `status: ${JSON.stringify(cont)}; tentativas_codigo=${lk.tentativas_codigo}, bloqueios_total=${lk.bloqueios_total}, registros codigo_errado=${errados}`, (cont[401] ?? 0) === 4 && !cont[303] && (cont[429] ?? 0) === 36);
    const e2 = await C.nova(cA, "Lola Oito-b", "2027-04-16", 1, {}, 810);
    const mistura = await Promise.all(Array.from({ length: 12 }, (_, i) => abrir(e2.link, { codigo: i === 7 ? e2.link.codigo! : "111111" })));
    R("L8b", "12 POSTs em paralelo: 11 errados e 1 certo (o 8o)", "nunca ha mais de 4 respostas 401 (5 tentativas contam, a 5a bloqueia); o certo so passa se chegar antes do 5o erro", `status por posicao: ${mistura.map((m) => m.status).join(",")}`, mistura.filter((m) => m.status === 401).length <= 4);
    const e3 = await C.nova(cA, "Luciana Oito-c", "2027-04-17", 1, {}, 820);
    const sts: number[] = [];
    for (let i = 0; i < 6; i++) sts.push((await abrir(e3.link, { codigo: "222222", aparelho: crypto.randomBytes(16).toString("hex") })).status);
    R("L8c", "6 erros trocando o cookie de aparelho a cada tentativa", "o contador e do LINK: bloqueia na 5a (429)", sts.join(","), sts[4] === 429 && sts[5] === 429);
    const e4 = await C.nova(cA, "Lidiane Oito-d", "2027-04-18", 1, {}, 830);
    for (let b = 0; b < 3; b++) {
      for (let i = 0; i < 5; i++) await abrir(e4.link, { codigo: "333333" });
      await priv("update galeria_link set bloqueado_ate = null where galeria_id = $1 and revogado_em is null", [e4.galeria]);
    }
    const [l4] = await priv("select bloqueios_total, revogado_em is not null as revogado from galeria_link where galeria_id = $1 order by criado_em desc limit 1", [e4.galeria]);
    const apos = await abrir(e4.link);
    R("L8d", "3 bloqueios seguidos (zerando bloqueado_ate no MEU banco de teste entre eles, para nao esperar 15 min)", "link REVOGADO no 3o bloqueio; codigo certo depois: 404", `bloqueios_total=${l4.bloqueios_total}, revogado=${l4.revogado}; codigo certo depois: ${apos.status}`, Number(l4.bloqueios_total) === 3 && l4.revogado && apos.status === 404);
    const e5 = await C.nova(cA, "Lilian Oito-e", "2027-04-19", 1, {}, 840);
    const formatos = ["", " ", "12345", "1234567", "abcdef", "\u0661\u0662\u0663\u0664\u0665\u0666", `${e5.link.codigo}\u0000`, `${e5.link.codigo}'--`, "0".repeat(5000), `${e5.link.codigo}${e5.link.codigo}`];
    const out: number[] = [];
    for (const f of formatos.slice(0, 4)) out.push((await abrir(e5.link, { codigo: f })).status);
    R("L8e", "Codigos de formato estranho (vazio, espaco, 5 digitos, 7 digitos) contam como tentativa e nunca abrem", "401 nas 4 primeiras (5a bloqueia)", `4 primeiros: ${out.join(",")}`, out.every((s) => s === 401));
    const resto: number[] = [];
    for (const f of formatos.slice(4)) resto.push((await abrir(e5.link, { codigo: f })).status);
    R("L8f", "Restante: letras, digitos arabes, NUL, SQL, 5000 car., codigo duplicado (apos o bloqueio)", "nenhum 303 (bloqueado ou errado)", resto.join(","), resto.every((s) => s !== 303));
  });
}
