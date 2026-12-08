// Landing publica /apresentacao (TSK-0043, DEC-0022). Numeros de WhatsApp aqui sao CLARAMENTE FICTICIOS e existem so dentro do teste.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarManipulador } from "../src/nucleo/manipulador.ts";
import { CSP } from "../src/web/seguranca.ts";
import { CSS_LANDING } from "../src/web/landing-estilos.ts";
import { IMAGENS_LANDING } from "../src/web/assets-landing.ts";
import { linkWhatsapp, numeroContato, paginaLanding, MSG_WHATSAPP } from "../src/web/landing.ts";
import { REGISTRO_ROTAS } from "../src/web/registro-rotas.ts";
import { montarApp } from "./ajuda-app.ts";

const FICTICIO = "551100000000";
const h = { host: "127.0.0.1:4320" };
const pedir = (config: { whatsappContato?: string }, caminho: string, extra: Record<string, string> = {}, metodo = "GET") =>
  criarManipulador({ porta: 4320, ...config })(new Request(`http://127.0.0.1:4320${caminho}`, { method: metodo, headers: { ...h, ...extra } }));

test("a landing esta no registro central como rota estatica publica; '/' continua sendo do login", () => {
  const e = REGISTRO_ROTAS.find((x) => x.id === "apresentacao");
  assert.ok(e && e.grupo === "estatica" && e.padrao.test("/apresentacao") && !e.padrao.test("/apresentacao/x"));
  assert.ok(!REGISTRO_ROTAS.filter((x) => x.id !== "auth").some((x) => x.padrao.test("/")), "nenhuma outra rota pode ocupar '/'");
});

test("responde 200 sem sessao, sem cookie novo, com CSP padrao e sem formulario", async () => {
  const r = await pedir({}, "/apresentacao");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-security-policy"), CSP);
  assert.equal(r.headers.get("set-cookie"), null);
  assert.ok(r.headers.get("content-type")!.startsWith("text/html"));
  const t = await r.text();
  assert.ok(!/<input|<textarea|<select|<script/i.test(t), "sem campo de entrada nem script");
  const formularios = [...t.matchAll(/<form[^>]*>/g)].map((m) => m[0]);
  assert.ok(formularios.length > 0 && formularios.every((f) => f.includes('action="/preferencias/tema"') && f.includes('method="post"')), "so o seletor de tema (sem coleta de dados)");
  assert.ok(!/\sstyle=|<style|\son[a-z]+=/i.test(t), "sem inline");
});

test("tem todas as secoes e ancoras, e 'Ver o que ja existe' leva a 'Como funciona'", async () => {
  const t = await (await pedir({ whatsappContato: FICTICIO }, "/apresentacao")).text();
  for (const id of ["beneficios", "recursos", "como-funciona", "protecao", "planos", "prova-social", "perguntas", "contato"]) assert.ok(t.includes(`id="${id}"`), id);
  assert.ok(/<a class="btn btn-secondary" href="#como-funciona">Ver o que já existe<\/a>/.test(t));
  assert.ok(t.includes('<a class="btn btn-quiet nav-entrar" href="/entrar">Entrar</a>'));
  for (const f of ["<header", "<main", "<footer", "<h1"]) assert.ok(t.includes(f), f);
  assert.equal((t.match(/<h1/g) ?? []).length, 1);
});

test("ajustes do PM: selo 'Em teste', sem valores, sem GB, sem 'cobranca', protecao honesta", async () => {
  const t = await (await pedir({ whatsappContato: FICTICIO }, "/apresentacao")).text();
  assert.ok(t.includes("Em teste") && t.includes("Planos em definição"));
  for (const proibido of ["Disponível agora", "R$", " GB", "cobranças", "Cobrança sem", "sem limite", "aparelhos", "Preço de lançamento", "Essencial", "Profissional"]) assert.ok(!t.includes(proibido), `nao pode conter: ${proibido}`);
  assert.ok(t.includes("Controle de pagamentos sem constrangimento") && t.includes("controle financeiro"));
  assert.ok(t.includes("Registro de quando a galeria foi aberta."));
  assert.ok(/Não impede print|Não\. Nenhum sistema consegue impedir print/.test(t));
  assert.ok(!/impedimos|impede print das|100% protegid|à prova de/i.test(t));
  assert.ok(!/(depoimento|“|”)[^<]{0,40}(recomendo|adorei|amei)/i.test(t));
  assert.ok(!/\d+\s*(clientes|fotógrafas|estúdios)\b/i.test(t), "nenhum numero de clientes inventado");
});

test("nao vaza dados de nenhum estudio nem aponta rota protegida (cookie de sessao ignorado)", async () => {
  const app = await montarApp();
  const r = await app.pedir("/apresentacao", { cookie: app.cookieA });
  assert.equal(r.status, 200);
  const t = await r.text();
  for (const dado of ["Estudio Ficticio", "ana.teste", "bia.teste", "Ana Teste", "Bia Teste", app.estudioA, app.estudioB, app.cookieA.split("=")[1]]) assert.ok(!t.includes(String(dado)), `vazou: ${dado}`);
  assert.ok(!/href="\/(inicio|clientes|agenda|ensaios|auditoria|configuracoes|sair)/.test(t));
  const hrefs = [...t.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  for (const x of hrefs) assert.ok(x.startsWith("#") || x.startsWith("/assets/") || x === "/entrar" || x === "/apresentacao" || x.startsWith("https://wa.me/"), `href inesperado: ${x}`);
  await app.banco.fechar?.();
});

test("sem a variavel, os botoes do WhatsApp nao sao renderizados e nao ha link quebrado", async () => {
  for (const cfg of [{}, { whatsappContato: "" }]) {
    const t = await (await pedir(cfg, "/apresentacao")).text();
    assert.ok(!t.includes("wa.me") && !t.includes("Quero conhecer primeiro") && !t.includes("Contato pelo WhatsApp"));
    assert.ok(t.includes("Planos em definição") && t.includes("Ver o que já existe"));
    assert.ok(!/href=""|href="#"/.test(t));
  }
});

test("com a variavel valida, o link wa.me sai bem formado, codificado e abre em nova aba com rel seguro", async () => {
  const t = await (await pedir({ whatsappContato: FICTICIO }, "/apresentacao")).text();
  const conhecer = `https://wa.me/${FICTICIO}?text=Ol%C3%A1!%20Vi%20a%20Primeira%20Luz%20e%20quero%20conhecer.`;
  const planos = `https://wa.me/${FICTICIO}?text=Ol%C3%A1!%20Vi%20os%20planos%20da%20Primeira%20Luz%20e%20quero%20saber%20mais.`;
  assert.equal(linkWhatsapp(FICTICIO, MSG_WHATSAPP.conhecer), conhecer);
  assert.equal(linkWhatsapp(FICTICIO, MSG_WHATSAPP.planos), planos);
  const ancoras = [...t.matchAll(/<a [^>]*href="https:\/\/wa\.me[^>]*>/g)].map((m) => m[0]);
  assert.ok(ancoras.length >= 4, "navbar (2), hero, planos, chamada final, rodape");
  for (const a of ancoras) assert.ok(a.includes('target="_blank"') && a.includes('rel="noopener noreferrer"'), a);
  assert.ok(t.includes(`href="${conhecer}"`) && t.includes(`href="${planos}"`));
  assert.equal([...t.matchAll(/href="https:\/\/wa\.me\/(\d+)\?/g)].every((m) => m[1] === FICTICIO), true);
});

test("um so botao principal ambar por secao", async () => {
  const t = await (await pedir({ whatsappContato: FICTICIO }, "/apresentacao")).text();
  const corpo = t.split("<main")[1].split("</main>")[0];
  for (const sec of corpo.split("<section").slice(1)) assert.ok((sec.match(/class="btn"/g) ?? []).length <= 1);
});

test("numero invalido e ignorado (regex ^\\d{10,15}$)", async () => {
  for (const ruim of ["abc", "123", "+551100000000", "55 11 0000 0000", "1234567890123456", "551100000000\n", "55110000000a", "<script>", "../x", "551100000000&text=x", "٥٥١١٠٠٠٠٠٠٠٠"]) {
    assert.equal(numeroContato(ruim), null, ruim);
    assert.equal(linkWhatsapp(ruim, "x"), null);
    const t = await (await pedir({ whatsappContato: ruim }, "/apresentacao")).text();
    assert.ok(!t.includes("wa.me") && !t.includes("Quero conhecer primeiro"), ruim);
  }
  assert.equal(numeroContato("1234567890"), "1234567890");
  assert.equal(numeroContato("123456789012345"), "123456789012345");
  assert.equal(numeroContato(undefined), null);
});

test("imagens: tamanho declarado, lazy (exceto a primeira), sem recurso externo, CSS sem inline nem url externa", async () => {
  const t = paginaLanding(FICTICIO);
  const imgs = [...t.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
  assert.ok(imgs.length >= 4);
  imgs.forEach((i, n) => {
    assert.ok(/width="\d+"/.test(i) && /height="\d+"/.test(i) && /alt="[^"]{10,}/.test(i), i);
    assert.equal(i.includes('loading="lazy"'), n > 0, i);
    assert.ok(/src="\/assets\/landing\/[a-z]+\.jpg"/.test(i));
  });
  assert.ok(!/(src|href)="(https?:)?\/\/(?!wa\.me\/)/.test(t));
  assert.ok(!/url\((?!"\/assets\/)/.test(CSS_LANDING) && !/@import|https?:/.test(CSS_LANDING));
  for (const [nome, i] of Object.entries(IMAGENS_LANDING)) {
    const r = await pedir({}, `/assets/landing/${nome}.jpg`);
    assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "image/jpeg");
    const b = new Uint8Array(await r.arrayBuffer());
    assert.deepEqual([...b.slice(0, 3)], [0xff, 0xd8, 0xff], nome);
    assert.ok(i.largura > 0 && i.altura > 0);
  }
  assert.equal((await pedir({}, "/assets/landing/outra.jpg")).status, 404);
  const css = await pedir({}, "/assets/landing.css");
  assert.equal(css.status, 200); assert.ok(css.headers.get("content-type")!.startsWith("text/css"));
});

test("nao quebra o fluxo atual: '/' redireciona ao painel, login abre, painel sem sessao volta ao login", async () => {
  const app = await montarApp();
  const raiz = await app.pedir("/");
  assert.equal(raiz.status, 303); assert.equal(raiz.headers.get("location"), "/inicio");
  assert.equal((await app.pedir("/entrar")).status, 200);
  for (const p of ["/inicio", "/clientes", "/agenda", "/auditoria", "/configuracoes"]) {
    const r = await app.pedir(p);
    assert.equal(r.status, 303, p); assert.equal(r.headers.get("location"), "/entrar", p);
  }
  assert.equal((await app.pedir("/apresentacao/x")).status, 404);
  const logada = await app.pedir("/inicio", { cookie: app.cookieA });
  assert.equal(logada.status, 200);
  await app.banco.fechar?.();
});

test("rotas estaticas aceitam so GET e HEAD; outros metodos recebem 405 com Allow (TSK-0045)", async () => {
  for (const caminho of ["/apresentacao", "/saude", "/exemplo", "/assets/app.css", "/assets/icones.svg", "/assets/fontes/InstrumentSans-Variable.woff2"]) {
    for (const metodo of ["POST", "PUT", "DELETE", "PATCH"]) {
      const r = await pedir({}, caminho, {}, metodo);
      assert.equal(r.status, 405, `${metodo} ${caminho}`);
      assert.equal(r.headers.get("allow"), "GET, HEAD");
    }
    assert.equal((await pedir({}, caminho, {}, "GET")).status, 200, `GET ${caminho}`);
    assert.equal((await pedir({}, caminho, {}, "HEAD")).status, 200, `HEAD ${caminho}`);
  }
});

test("contatoValido (servidor): so 10 a 15 digitos; o resto vira vazio", async () => {
  const { contatoValido } = await import("../src/adaptadores/local/servidor.ts");
  assert.equal(contatoValido("551100000000"), "551100000000");
  for (const ruim of [undefined, "", "123", "55 11 0000 0000", "+551100000000", "1234567890123456", "abc1234567890", "5511000000\n00"]) assert.equal(contatoValido(ruim), "", String(ruim));
});
