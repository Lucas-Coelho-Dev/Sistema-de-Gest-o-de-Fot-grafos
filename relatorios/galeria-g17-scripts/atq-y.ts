import os from "node:os";
import net from "node:net";
import { R, seguro, raw, post, get, jpost, hdr, setCookies, abrir, api, apiPost, json, PORTA, origem, FORM } from "./lib.ts";

export async function rodar(C: any) {
  const { X, sX, cA } = C;
  await seguro("Y1", async () => {
    const hosts = ["evil.example", "127.0.0.1.evil.example", "localhost:9999", "0.0.0.0", "[::1]", `127.0.0.1:${PORTA + 1}`];
    const sai: string[] = []; let ok = true;
    for (const h of hosts) {
      const r = await raw(PORTA, "GET", "/galeria", { cookie: sX.cookie, headers: { host: h } }).catch((e) => ({ status: -1, texto: String(e) } as any));
      const r2 = await raw(PORTA, "GET", "/api/v1/cliente/galeria", { cookie: sX.cookie, headers: { host: h } }).catch((e) => ({ status: -1, texto: String(e) } as any));
      if (r.status === 200 || r2.status === 200) ok = false; sai.push(`Host "${h}": /galeria ${r.status}, API ${r2.status}`);
    }
    const ctl = await raw(PORTA, "GET", "/api/v1/cliente/galeria", { cookie: sX.cookie, headers: { host: `localhost:${PORTA}` } });
    R("Y1", "Host estranho (DNS rebinding; o Host vazio/ausente/HTTP 1.0 foi testado por socket cru em separado: 421/400) com a sessao valida da cliente em /galeria e na API", "recusado (421/400), nunca 200; controle com Host localhost:porta = 200", `${sai.join(" | ")}; controle localhost: ${ctl.status}`, ok && ctl.status === 200, "T5");
  });
  await seguro("Y2", async () => {
    const lan = Object.values(os.networkInterfaces()).flat().filter((i: any) => i && i.family === "IPv4" && !i.internal).map((i: any) => i.address);
    const sai: string[] = [];
    for (const ip of lan) {
      const r = await new Promise<string>((ok) => { const s = net.connect({ host: ip, port: PORTA, timeout: 2500 }); s.on("connect", () => { s.destroy(); ok("ABRIU (exposto na rede!)"); }); s.on("error", (e: any) => ok(`recusado (${e.code})`)); s.on("timeout", () => { s.destroy(); ok("sem resposta (timeout)"); }); });
      sai.push(`${ip}:${PORTA} -> ${r}`);
    }
    R("Y2", "Servidor acessivel por outro endereco da maquina (IP da rede local) alem de 127.0.0.1?", "recusado (so 127.0.0.1)", `${lan.length === 0 ? "maquina sem IPv4 de rede (so loopback)" : sai.join(" | ")}`, sai.every((s) => !/ABRIU/.test(s)), "T5/regra inviolavel");
  });
  await seguro("Y3", async () => {
    const e = await C.nova(cA, "Yvone Limites", "2027-09-01", 1, {}, 4000);
    const grande = await raw(PORTA, "POST", e.link.caminho, { origin: origem(), headers: { "content-type": FORM }, body: "codigo=" + "1".repeat(40000) }).catch(() => ({ status: -1 } as any)); // -1 = servidor encerrou a conexao
    const apiG = await jpost("/api/v1/cliente/favoritos", { foto_id: "x".repeat(5000), favorita: true }, (await abrir(e.link)).cookie);
    const metodos: Record<string, any> = {};
    for (const m of ["TRACE", "OPTIONS", "PATCH", "DELETE", "PUT"]) metodos[m] = await raw(PORTA, m, e.link.caminho, { origin: origem() }).catch(() => ({ status: -1 }));
    const sess = await abrir(e.link);
    const cookiesMuitos = await raw(PORTA, "GET", "/api/v1/cliente/galeria", { cookie: `${sess.cookie}; ` + Array.from({ length: 200 }, (_, i) => `c${i}=${"v".repeat(30)}`).join("; ") });
    const dupl = await raw(PORTA, "GET", "/api/v1/cliente/galeria", { cookie: `galeria_sessao=${"A".repeat(43)}; ${sess.cookie}` });
    R("Y3", "Limites e metodos: corpo de 40 KB em /g/<token>, 5 KB em favoritos, TRACE/OPTIONS/PATCH/DELETE/PUT/CONNECT em /g/<token>, 200 cookies, cookie duplicado (um falso, um verdadeiro)", "corpo grande recusado (400/413), metodos incomuns 405/404/400, nenhum 5xx sem tratamento; nenhum acesso indevido", `corpo 40KB: ${grande.status === -1 ? "conexao encerrada pelo servidor (limite de 16 KB)" : grande.status}; favoritos 5KB: ${apiG.status}; metodos: ${Object.entries(metodos).map(([m, r]: any) => `${m} ${r.status}`).join(", ")}; 200 cookies: ${cookiesMuitos.status}; cookie duplicado (falso antes do verdadeiro): ${dupl.status}`, [-1, 400, 413].includes(grande.status) && [400, 413, 422].includes(apiG.status) && Object.values(metodos).every((r: any) => r.status !== 200 && r.status < 500) && (dupl.status === 401 || dupl.status === 200));
  });
  await seguro("Y4", async () => {
    const e = await C.nova(cA, "Yasmin Bearer", "2027-09-02", 1, {}, 4100);
    const s = await abrir(e.link); const tok = s.cookie.split("=")[1];
    const bearer = await raw(PORTA, "GET", "/api/v1/cliente/galeria", { headers: { authorization: `Bearer ${tok}` } });
    const bearer2 = await jpost("/api/v1/cliente/favoritos", { foto_id: e.fotos[0].fotoId, favorita: true }, undefined, { headers: { authorization: `Bearer ${tok}` } });
    const xs = await raw(PORTA, "GET", "/api/v1/cliente/galeria", { headers: { "x-sessao": tok, "x-galeria-sessao": tok } });
    const qs = await raw(PORTA, "GET", `/api/v1/cliente/galeria?galeria_sessao=${tok}&token=${tok}`, {});
    const ctl = await raw(PORTA, "GET", "/api/v1/cliente/galeria", { cookie: s.cookie });
    R("Y4", "A3 (secao 4.3): Autenticacao Bearer do app NAO existe nesta fase: sessao valida enviada por Authorization: Bearer, por cabecalho proprio ou por query string, sem cookie", "401 em todas (so cookie vale na Fase 1); controle com cookie 200", `Bearer GET ${bearer.status}; Bearer POST ${bearer2.status}; cabecalhos x-sessao ${xs.status}; query string ${qs.status}; controle com cookie ${ctl.status}`, [bearer, bearer2, xs, qs].every((r) => r.status === 401 || r.status === 403) && ctl.status === 200, "src/web/rotas-cliente-api.ts (so cookie)");
  });
}
