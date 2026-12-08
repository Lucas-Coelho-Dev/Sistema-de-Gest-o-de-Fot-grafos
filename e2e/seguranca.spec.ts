// Seguranca equivalente (TSK-0045): em TODOS os perfis, as mesmas recusas. A seguranca vem do servidor, nao da tela.
import { test, expect, request as pwRequest } from "@playwright/test";
import { ANA, BASE, BIA, descobrir, entrarPelaTela, entrarPorApi, UUID_INEXISTENTE } from "./ajuda.ts";

const normalizar = (t: string) => t.replace(/\s+/g, " ").replace(/nonce-[A-Za-z0-9+/=_-]+/g, "nonce");

test("pagina protegida sem sessao volta ao login (na tela, em todos os perfis)", async ({ page }) => {
  for (const rota of ["/inicio", "/clientes", "/clientes/novo", "/agenda", "/auditoria", "/configuracoes", `/clientes/${UUID_INEXISTENTE}`]) {
    await page.goto(rota);
    expect(new URL(page.url()).pathname, rota).toBe("/entrar");
    await expect(page.locator("#senha")).toBeVisible();
  }
});

test("sem sessao: GET e POST protegidos recebem a mesma recusa (303 para /entrar)", async ({ playwright }, info) => {
  const ctx = await playwright.request.newContext({ baseURL: BASE, userAgent: await ua(info) });
  for (const rota of ["/inicio", "/clientes", "/auditoria", "/configuracoes"]) {
    const r = await ctx.get(rota, { maxRedirects: 0 });
    expect(r.status(), rota).toBe(303);
    expect(r.headers().location).toBe("/entrar");
  }
  const p = await ctx.post("/clientes/novo", { form: { nome: "X" }, headers: { origin: BASE }, maxRedirects: 0 });
  expect(p.status()).toBe(303);
  expect(p.headers().location).toBe("/entrar");
  await ctx.dispose();
});

test("estudio A nao abre dado do estudio B: mesma recusa que um id inexistente, sem vazar nada", async ({ page }, info) => {
  const agente = await ua(info);
  const apiB = await entrarPorApi(agente, BIA);
  const b = await descobrir(apiB);
  await apiB.dispose();
  await entrarPelaTela(page, ANA);

  const recusas: Record<string, { status: number; corpo: string }> = {};
  const abrir = async (rotulo: string, rota: string) => {
    const r = await page.request.get(rota, { maxRedirects: 0 });
    recusas[rotulo] = { status: r.status(), corpo: normalizar(await r.text()) };
  };
  await abrir("ficha-de-B", b.cliente);
  await abrir("saude-de-B", `${b.cliente}/saude`);
  await abrir("consentimentos-de-B", `${b.cliente}/consentimentos`);
  await abrir("ensaio-de-B", b.ensaio);
  await abrir("mensagem-de-B", `${b.ensaio}/mensagem/confirmar`);
  await abrir("cliente-inexistente", `/clientes/${UUID_INEXISTENTE}`);
  await abrir("ensaio-inexistente", `/ensaios/${UUID_INEXISTENTE}`);

  for (const [k, v] of Object.entries(recusas)) {
    expect(v.status, k).toBe(404);
    expect(v.corpo, `${k} nao pode conter o nome do cliente de B`).not.toContain(b.nomeCliente);
  }
  // a recusa de B e identica a de um id que nao existe (nao revela que o dado existe em outro estudio)
  expect(recusas["ficha-de-B"].corpo.replace(b.cliente, "ID")).toBe(recusas["cliente-inexistente"].corpo.replace(`/clientes/${UUID_INEXISTENTE}`, "ID"));
  expect(recusas["ensaio-de-B"].status).toBe(recusas["ensaio-inexistente"].status);
  // o corpo tambem: igual ao de um id inexistente e sem nenhum dado de B (id do ensaio, id e nome do cliente)
  const idEnsaioB = b.ensaio.split("/").pop() ?? b.ensaio;
  expect(recusas["ensaio-de-B"].corpo.replace(b.ensaio, "ID")).toBe(recusas["ensaio-inexistente"].corpo.replace(`/ensaios/${UUID_INEXISTENTE}`, "ID"));
  expect(recusas["ensaio-de-B"].corpo, "o corpo da recusa nao pode citar o ensaio de B").not.toContain(idEnsaioB);
  expect(recusas["ensaio-de-B"].corpo, "o corpo da recusa nao pode citar o cliente de B").not.toContain(b.nomeCliente);
  expect(recusas["ensaio-de-B"].corpo, "o corpo da recusa nao pode citar o id do cliente de B").not.toContain(b.cliente.split("/").pop() ?? b.cliente);

  // na tela tambem: a pagina aberta pelo navegador mostra a recusa
  const resp = await page.goto(b.cliente);
  expect(resp?.status()).toBe(404);
});

test("POST sem origem valida e recusado (origem externa, referer externo, sem origem), logado ou nao", async ({ page, playwright }, info) => {
  await entrarPelaTela(page, ANA);
  const casos: [string, Record<string, string>][] = [
    ["origem externa", { origin: "http://evil.test" }],
    ["origem 'null'", { origin: "null" }],
    ["referer externo", { referer: "http://evil.test/x" }],
    ["sem origem nem referer", {}],
  ];
  const anon = await playwright.request.newContext({ baseURL: BASE, userAgent: await ua(info) });
  for (const [rotulo, headers] of casos) {
    for (const rota of ["/clientes/novo", "/entrar", "/ensaios/novo", "/sair"]) {
      const logado = await page.request.post(rota, { form: { nome: "Nao deve criar", email: "x", senha: "y" }, headers, maxRedirects: 0 });
      expect(logado.status(), `logado ${rotulo} ${rota}`).toBe(403);
      const anonimo = await anon.post(rota, { form: { nome: "Nao deve criar", email: "x", senha: "y" }, headers, maxRedirects: 0 });
      expect(anonimo.status(), `anonimo ${rotulo} ${rota}`).toBe(403);
    }
  }
  // nada foi criado: a lista de clientes nao tem o nome do ataque
  await page.goto("/clientes");
  await expect(page.getByText("Nao deve criar")).toHaveCount(0);
  await anon.dispose();
});

test("cookie de sessao: HttpOnly, SameSite=Strict, invisivel ao JavaScript da pagina", async ({ page, context, browserName }, info) => {
  // O que o SERVIDOR manda no cabecalho Set-Cookie (vale para qualquer navegador).
  const api = await pwRequest.newContext({ baseURL: BASE, userAgent: await ua(info) });
  const login = await api.post("/entrar", { form: { email: ANA.email, senha: ANA.senha }, headers: { origin: BASE }, maxRedirects: 0 });
  const setCookie = login.headers()["set-cookie"] ?? "";
  expect(setCookie).toMatch(/^sessao=/);
  expect(setCookie).toContain("HttpOnly");
  expect(setCookie).toContain("SameSite=Strict");
  await api.dispose();
  await entrarPelaTela(page, ANA);
  // O que o navegador guardou. O WebKit do Playwright informa sameSite "None" em cookies().sameSite mesmo com Strict no cabecalho
  // (limitacao da API dele); por isso o sameSite do armazenado so e conferido no Chromium.
  const sessao = (await context.cookies()).find((c) => c.name === "sessao");
  expect(sessao, "cookie sessao").toBeTruthy();
  expect(sessao!.httpOnly).toBe(true);
  if (browserName === "chromium") expect(sessao!.sameSite).toBe("Strict");
  expect(await page.evaluate(() => document.cookie)).not.toContain("sessao");
});

test("rotas estaticas so aceitam GET e HEAD (405 com Allow) e nao criam sessao", async ({ playwright }, info) => {
  const ctx = await playwright.request.newContext({ baseURL: BASE, userAgent: await ua(info) });
  for (const rota of ["/apresentacao", "/saude", "/assets/app.css"]) {
    const r = await ctx.post(rota, { data: "x", headers: { origin: BASE } });
    expect(r.status(), rota).toBe(405);
    expect(r.headers().allow).toBe("GET, HEAD");
    expect(r.headers()["set-cookie"]).toBeUndefined();
  }
  await ctx.dispose();
});

test("host estranho (anti-rebinding) e recusado com 421", async ({ playwright }, info) => {
  const ctx = await playwright.request.newContext({ baseURL: BASE, userAgent: await ua(info), extraHTTPHeaders: { host: "evil.test" } });
  const r = await ctx.get("/entrar", { maxRedirects: 0 });
  expect(r.status()).toBe(421);
  await ctx.dispose();
});

/** user agent do perfil, para a recusa valer para o mesmo navegador simulado */
async function ua(info: import("@playwright/test").TestInfo): Promise<string | undefined> {
  return (info.project.use as { userAgent?: string }).userAgent;
}
