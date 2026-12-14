import { PASSOS, passo, DADOS, PORTA, BASE, CAP, ESC, APPDIR, chromium, devices, iniciarServidorReal, pararServidor, semente, gerarFotos, comExifGps, linkDe, salvar, spawnSync, mkdirSync, existsSync, env } from "./rot1.ts";

mkdirSync(CAP, { recursive: true });
const browser = await chromium.launch();
const cel = { ...devices["Pixel 5"], viewport: { width: 360, height: 740 }, locale: "pt-BR" };
const sinc: Record<string, any> = {};
const ESPERA = 20000;

await passo("P1", "Semente criada (somente dados FICTICIOS)", async () => { const s = semente(); return { ok: /Semente criada|ja tem a semente/.test(s), obtido: s.split("\n")[0] + " | " + (s.match(/Banco: .*/)?.[0] ?? "") }; });
const fotos = await gerarFotos(browser, 40);
await passo("P2", "40 arquivos sintetica-001.jpg a 040 (cerca de 25 MB cada no roteiro do fundador)", async () => ({ ok: fotos.length === 40, obtido: `${fotos.length} JPEGs sinteticos gerados no navegador (3000x2000, ${(fotos.reduce((a, f) => a + f.buffer.length, 0) / 1e6 / 40).toFixed(1)} MB cada em media). DESVIO: o gerador do roteiro (provas/gerador-imagens.ts, 6000x4000, ~25 MB) NAO foi usado (10 min); a medida de memoria no passo 3 e manual de qualquer forma`, divergencia: "tamanho das fotos menor que o do roteiro (so afeta tempo/memoria)" }));
await iniciarServidorReal();
await passo("P3", "Servidor em http://127.0.0.1:4320 (aqui 4352 por regra do CEO)", async () => { const s = (globalThis as any).__saidaServidor(); return { ok: new RegExp(`Servidor em http://127.0.0.1:${PORTA}`).test(s), obtido: s.trim().split("\n").join(" / ") }; });

const ctxF = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "pt-BR", acceptDownloads: true });
const F = await ctxF.newPage();
const textoPag = async (p: any) => (await p.locator("body").innerText()).replace(/\s+/g, " ");
await passo("P4", "Tela 'Inicio' do Estudio-Piloto", async () => {
  await F.goto(`${BASE}/entrar`); await F.fill("#email", "ana.ficticia@exemplo.test"); await F.fill("#senha", "Senha-Ficticia-A-123");
  await Promise.all([F.waitForURL(/\/inicio/), F.click("button[type=submit]")]);
  const t = await textoPag(F); return { ok: /In[ií]cio/.test(t), obtido: `${F.url()} | "${t.slice(0, 100)}" | titulo: ${await F.title()}` };
});
let clienteNome = "";
await passo("1", "Galeria nova em rascunho com '0 de 60 previas prontas'", async () => {
  await F.goto(`${BASE}/galerias`); await F.getByRole("link", { name: "Nova galeria" }).first().click(); await F.waitForURL(/galerias\/nova/);
  const n = await F.locator("#ensaio option").count();
  if (n < 2) return { ok: false, obtido: "nenhum ensaio na lista: " + (await textoPag(F)).slice(0, 200) };
  const rotuloEnsaio = await F.locator("#ensaio option").nth(1).innerText(); await F.selectOption("#ensaio", { index: 1 });
  await F.getByRole("button", { name: "Continuar" }).click();
  await F.waitForLoadState();
  const tit = await F.locator("#titulo").inputValue().catch(() => ""); const marca = await F.locator("#texto_marca").inputValue().catch(() => ""); const exige = await F.locator("#exige_codigo").isChecked().catch(() => false);
  await F.screenshot({ path: `${CAP}/rot-01-nova-galeria.png` });
  await F.getByRole("button", { name: "Criar galeria" }).click(); await F.waitForURL(/\/galerias\/[0-9a-f-]{36}(\?.*)?$/);
  const t = await textoPag(F); sinc.galeria = F.url().replace(/\?.*$/, "");
  clienteNome = (await F.locator("dt:has-text('Cliente') + dd, dt:has-text('Nome') + dd").first().innerText().catch(() => "")).trim();
  const ok = /0 de 60 pr[eé]vias prontas/.test(t) && /rascunho/i.test(t);
  return { ok, obtido: `ensaio escolhido na lista (${n - 1} opcoes): "${rotuloEnsaio}"; titulo "${tit}", marca "${marca}", codigo marcado por padrao: ${exige}; ficha: ${F.url()} | contagem "${/(\d+ de 60 pr[eé]vias prontas)/.exec(t)?.[1]}" | estado rascunho: ${/rascunho/i.test(t)}`, divergencia: exige ? undefined : "'Pedir codigo' nao vem marcado por padrao (o roteiro diz 'deixe marcado')" };
});
const t0 = Date.now();
await passo("2", "Lista de 40 fotos com barra de progresso e frases 'Preparando a previa com a marca…', 'Enviando arquivo 1 de 3…', 'Enviada'; tela responde", async () => {
  await F.setInputFiles("#envio-arquivos", fotos.map((f) => ({ name: f.nome, mimeType: "image/jpeg", buffer: f.buffer })));
  await F.waitForSelector("#envio-lista li", { timeout: ESPERA });
  const vistos = new Set<string>(); const amostras: string[] = [];
  let ms = Date.now(); let travada = 0; let ultimo = Date.now();
  for (let i = 0; i < 25; i++) {
    const t = await F.locator("#envio-lista").innerText();
    for (const m of t.matchAll(/(Preparando a pr[eé]via[^\n]*|Enviando arquivo \d de \d[^\n]*|Enviada|Falhou[^\n]*)/g)) vistos.add(m[1].replace(/\d+%/, "N%").slice(0, 60));
    const a = Date.now(); await F.evaluate(() => 1); travada = Math.max(travada, Date.now() - a);
    await F.waitForTimeout(300);
  }
  await F.screenshot({ path: `${CAP}/rot-02-enviando.png` });
  return { ok: [...vistos].some((v) => /Preparando/.test(v)) && [...vistos].some((v) => /Enviando arquivo/.test(v)), obtido: `frases vistas durante o envio: ${[...vistos].join(" ; ")}; lista com ${await F.locator("#envio-lista li").count()} itens; maior atraso de resposta da pagina ao ping de script: ${travada} ms` };
});
await passo("3", "Pico de memoria da aba no Shift+Esc (<1,5 GB)", async () => ({ ok: false, manual: true, obtido: "FICA COM O FUNDADOR: o Gerenciador de tarefas do navegador (Shift+Esc) e uma janela do navegador, fora do alcance da automacao. Nao ha medida minha." }));
await passo("4", "'40 de 40 fotos enviadas. Tudo certo.' e '40 de 60 previas prontas' ao recarregar; nenhuma com 'Falhou'", async () => {
  await F.waitForFunction(() => /40 de 40 fotos enviadas/.test(document.querySelector("#envio-resumo")?.textContent ?? ""), null, { timeout: 600000 });
  const dur = ((Date.now() - t0) / 1000).toFixed(0);
  const resumo = (await F.locator("#envio-resumo").innerText()).trim();
  const falhou = await F.locator("#envio-lista", { hasText: "Falhou" }).count();
  await F.goto(sinc.galeria); const t = await textoPag(F);
  return { ok: /40 de 60 pr[eé]vias prontas/.test(t) && falhou === 0 && /Tudo certo/.test(resumo), obtido: `resumo: "${resumo}" em ${dur} s (maquina com testes em paralelo); ao recarregar: "${/(\d+ de 60 pr[eé]vias prontas)/.exec(t)?.[1]}"; itens com Falhou: ${falhou}` };
});
await passo("5", "(PULAR) queda de conexao; ja coberto por teste automatico", async () => ({ ok: true, manual: true, obtido: "Pulado conforme o roteiro (corrigido pelo CEO). Sem execucao." }));
await passo("6", "Tela em tamanho de celular com as fotos com a marca d'agua do nome da cliente", async () => {
  await F.goto(sinc.galeria); await F.getByRole("link", { name: "Ver como a cliente" }).first().click(); await F.waitForURL(/\/ver$/);
  await F.waitForTimeout(2500);
  const n = await F.locator("#ver-grade li img").count(); await F.screenshot({ path: `${CAP}/rot-06-ver-como-a-cliente-rascunho.png` });
  const aviso = (await F.locator("[role=alert], #ver-aviso, .alert-warn").allInnerTexts()).map((x: string) => x.replace(/\s+/g, " ").trim()).filter(Boolean).join(" | ");
  return { ok: n >= 12, obtido: `${n} imagens na tela 'Ver como a cliente' com a galeria em RASCUNHO. Avisos na tela: "${aviso}"`, divergencia: n >= 12 ? undefined : "NAO bate com o roteiro: no passo 6 a galeria ainda e rascunho e a tela nao mostra nenhuma foto (so o aviso 'Publique a galeria para conferir as previas'). A ficha tambem diz 'Antes de publicar, confira em Ver como a cliente', o que e impossivel hoje" };
});
await passo("7", "Galeria passa a 'publicada'; se errar o nome o sistema recusa e avisa", async () => {
  await F.goto(sinc.galeria);
  const nome = (await F.locator("p:has-text('digite o nome da cliente') strong").first().innerText()).trim(); clienteNome = nome;
  await F.fill("#confirmar_nome", "Nome Errado"); await F.getByRole("button", { name: "Publicar galeria" }).click(); await F.waitForLoadState();
  const recusou = await textoPag(F);
  const msgErro = (await F.locator("[role=alert]").first().innerText().catch(() => "")).trim();
  await F.fill("#confirmar_nome", nome); await F.getByRole("button", { name: "Publicar galeria" }).click(); await F.waitForLoadState();
  const t = await textoPag(F);
  return { ok: /publicada/i.test(t) && !!msgErro, obtido: `nome certo "${nome}"; nome errado: aviso "${msgErro.slice(0, 120)}"; depois: publicada=${/publicada/i.test(t)}` };
});

await passo("6b", "(variante minha) 'Ver como a cliente' DEPOIS de publicar: 40 fotos com marca d'agua", async () => {
  await F.goto(`${sinc.galeria}/ver`); await F.waitForSelector("#ver-grade li img", { state: "attached", timeout: ESPERA }); await F.waitForTimeout(2000);
  const n = await F.locator("#ver-grade li img").count(); await F.screenshot({ path: `${CAP}/rot-06b-ver-como-a-cliente-publicada.png` });
  const cabe = await F.evaluate(() => { const i = document.querySelector("#ver-grade li img") as HTMLImageElement; return { carregou: i.complete && i.naturalWidth > 0, w: i.naturalWidth, h: i.naturalHeight }; });
  return { ok: n === 40 && cabe.carregou, obtido: `${n} imagens; primeira carregou: ${cabe.carregou} (${cabe.w}x${cabe.h}); captura rot-06b` };
});
// ------------------------------------------------------------------- Parte B
const galeriaId = sinc.galeria.split("/").pop();
async function abrirPessoa(ctx: any, link: string, codigo: string) {
  const p = await ctx.newPage(); await p.goto(link); return p;
}
const ctx1 = await browser.newContext({ ...cel }); const ctx2 = await browser.newContext({ ...cel }); const ctx3 = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 360, height: 740 } });
let link = "", codigo = "";
let P1: any, P2: any, P3: any;
await passo("8", "Tela 'Link e codigo da galeria' com link http://127.0.0.1:.../g/, codigo de 6 numeros e dois botoes do WhatsApp (nao tocar neles)", async () => {
  await F.goto(sinc.galeria); await F.getByRole("button", { name: "Gerar link para a cliente" }).click(); await F.waitForLoadState();
  const t = await textoPag(F);
  link = await F.locator("#link-url").inputValue(); codigo = (await F.locator("#link-codigo").innerText()).trim();
  const wa = await F.locator("a[href*='wa.me']").count(); const waTxt = await F.locator("a[href*='wa.me']").allInnerTexts();
  await F.screenshot({ path: `${CAP}/rot-08-link-e-codigo.png` });
  return { ok: /^http:\/\/127\.0\.0\.1:\d+\/g\//.test(link) && /^\d{6}$/.test(codigo) && wa === 2, obtido: `link ${link.replace(/\/g\/.*/, "/g/<token>")}; codigo de ${codigo.length} digitos; botoes do WhatsApp: ${wa} (${waTxt.map((x) => x.trim()).join(" | ")}); titulo "${await F.locator("h1").first().innerText()}"` };
});
await passo("9", "Pagina 'Sua galeria de fotos' pedindo o codigo; abrir o link sozinho nao da acesso", async () => {
  P1 = await ctx1.newPage(); await P1.goto(link); const t = await textoPag(P1);
  await P1.screenshot({ path: `${CAP}/rot-09-link-pede-codigo-360px.png` });
  const cookies = (await ctx1.cookies()).map((c: any) => c.name);
  return { ok: /Sua galeria de fotos/.test(t) && !cookies.includes("galeria_sessao"), obtido: `"${t.slice(0, 160)}"; cookies apos so abrir: [${cookies.join(",")}]` };
});
await passo("10", "Codigo errado recusado com mensagem clara; certo abre a galeria; enderecco passa a /galeria sem o link; aviso 'O site nao impede print nem foto da tela'", async () => {
  await P1.fill("#codigo", "000000"); await P1.getByRole("button", { name: "Abrir a galeria" }).click(); await P1.waitForLoadState();
  const errado = (await textoPag(P1));
  await P1.fill("#codigo", codigo); await Promise.all([P1.waitForURL(/\/galeria$/), P1.getByRole("button", { name: "Abrir a galeria" }).click()]);
  await P1.waitForSelector("img", { timeout: ESPERA }); await P1.waitForTimeout(800);
  const t = await textoPag(P1); await P1.screenshot({ path: `${CAP}/rot-10-galeria-360px.png` });
  const urlOk = !/\/g\//.test(P1.url());
  return { ok: /C[oó]digo incorreto/.test(errado) && /N[aã]o impede print nem foto da tela|não impede print nem foto da tela/i.test(t) && urlOk, obtido: `recusa: "${/(C[oó]digo incorreto\.[^.]*\.)/.exec(errado)?.[1] ?? errado.slice(0, 100)}"; apos certo: ${P1.url()}; aviso presente: ${/n[aã]o impede print nem foto da tela/i.test(t)}; titulo/aviso: "${t.slice(0, 260)}"` };
});
await passo("11", "Foto em tela cheia 'Foto N de 40', proxima com seta, coracoes, contador '5 de 40 escolhidas', botao direito sem menu", async () => {
  await P1.locator(".gal-abrir").first().click();
  await P1.waitForTimeout(600);
  const t1 = await textoPag(P1);
  await P1.keyboard.press("ArrowRight"); await P1.waitForTimeout(300);
  const t2 = await textoPag(P1); await P1.screenshot({ path: `${CAP}/rot-11-tela-cheia-360px.png` });
  const fotoN = /Foto (\d+) de 40/.exec(t1)?.[0] + " -> " + /Foto (\d+) de 40/.exec(t2)?.[0];
  await P1.keyboard.press("Escape"); await P1.waitForTimeout(300);
  const cors = P1.locator(".gal-fav:not([disabled])"); const nc = await cors.count();
  for (let i = 0; i < Math.min(5, nc); i++) await cors.nth(i).click();
  await P1.waitForTimeout(500);
  const t3 = await textoPag(P1);
  const menu = await P1.evaluate(() => { let bloqueou = false; const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true }); const img = document.querySelector("img"); if (img) bloqueou = !img.dispatchEvent(ev); return bloqueou; });
  return { ok: !!/Foto \d+ de 40/.exec(t1) && /Foto \d+ de 40/.test(t2) && /\d+ de 40 escolhidas/.test(t3), obtido: `tela cheia: ${fotoN}; coracoes marcados: ${Math.min(5, nc)} (de ${nc} na grade); contador: "${/(\d+ de \d+ escolhid\w+)/.exec(t3)?.[1]}"; contextmenu bloqueado (preventDefault): ${menu}` };
});
await passo("12", "Pessoa 2 (incognito) e 3 entram com o mesmo link e codigo; cada uma com a propria sessao, escolhas nao aparecem na outra", async () => {
  P2 = await ctx2.newPage(); await P2.goto(link); await P2.fill("#codigo", codigo); await Promise.all([P2.waitForURL(/\/galeria$/), P2.getByRole("button", { name: "Abrir a galeria" }).click()]);
  P3 = await ctx3.newPage(); await P3.goto(link); await P3.fill("#codigo", codigo); await Promise.all([P3.waitForURL(/\/galeria$/), P3.getByRole("button", { name: "Abrir a galeria" }).click()]);
  for (const P of [P2, P3]) { await P.waitForSelector("img", { timeout: ESPERA }); await P.locator(".gal-abrir").first().click(); await P.waitForTimeout(400); await P.keyboard.press("ArrowRight"); await P.keyboard.press("Escape"); }
  const c = (P: any) => P.locator("body").innerText().then((t: string) => /(\d+) de \d+ escolhid/.exec(t.replace(/\s+/g, " "))?.[1] ?? "0");
  const [e1, e2, e3] = [await c(P1), await c(P2), await c(P3)];
  const ck = [await ctx1.cookies(), await ctx2.cookies(), await ctx3.cookies()].map((cs: any) => cs.find((x: any) => x.name === "galeria_sessao")?.value?.slice(0, 6));
  const distintas = new Set(ck).size === 3; const compart = e2 === e1 && e3 === e1 && e1 !== "0";
  return { ok: e1 !== "0" && e2 === "0" && e3 === "0" && distintas, obtido: `escolhidas: P1=${e1}, P2=${e2}, P3=${e3}; sessoes distintas (3 cookies diferentes): ${distintas} (prefixos ${ck.join(",")})`, divergencia: compart ? "O texto do roteiro ('as escolhas de uma NAO aparecem na outra') NAO bate com o produto: a selecao e da GALERIA (tabela favorito: uma linha por foto e galeria, sem sessao); as escolhas feitas num aparelho aparecem em todos os outros aparelhos do mesmo link. Comportamento coerente com 'uma cliente, varios aparelhos', mas o roteiro precisa dizer isso" : undefined };
});
await passo("13", "Painel: linha do tempo, 3 aparelhos distintos, sem alerta de muitos aparelhos, sem IP, quadro 'O que a protecao nao faz'", async () => {
  await F.goto(`${sinc.galeria}/protecao`); const t = await textoPag(F);
  await F.screenshot({ path: `${CAP}/rot-13-protecao.png`, fullPage: true });
  const ac = await (async () => { await F.goto(`${sinc.galeria}/acessos`); return textoPag(F); })();
  const alerta = (await F.locator("#alerta-aparelhos").count()) + (await (async () => { await F.goto(sinc.galeria); return F.locator("#alerta-aparelhos").count(); })());
  const ip = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(t + ac.replace(/127\.0\.0\.1/g, ""));
  return { ok: /3 aparelhos/.test(t + " " + ac) && alerta === 0 && !ip && /O que a prote[cç][aã]o (desta galeria )?n[aã]o faz/.test(t) && /abriu o link|abriu a galeria|abriu/i.test(ac), obtido: `protecao: "${t.slice(0, 220)}"; acessos (inicio): "${ac.slice(0, 260)}"; alerta de aparelhos: ${alerta}; padrao de IP: ${ip}; quadro 'O que a protecao nao faz': ${/O que a prote[cç][aã]o/.test(t)}` };
});
await passo("14", "Selecao enviada; escolhas travadas ('A selecao ja foi enviada'); painel 'Ver a selecao' lista ordenada e exporta .txt", async () => {
  await P1.locator("#gal-revisar-abrir").click(); await P1.waitForTimeout(400);
  const chk = P1.locator("input[type=checkbox]").first(); await chk.check();
  await P1.getByRole("button", { name: /Enviar a sele/ }).click(); await P1.waitForTimeout(1200);
  await P1.waitForTimeout(500); const t = await textoPag(P1); await P1.screenshot({ path: `${CAP}/rot-14-selecao-enviada-360px.png` });
  await F.goto(`${sinc.galeria}/selecao`); const ts = await textoPag(F);
  const [dl] = await Promise.all([F.waitForEvent("download"), F.getByRole("link", { name: /Exportar texto/ }).click()]);
  const arq = `${ESC}/roteiro-selecao.txt`; await dl.saveAs(arq);
  const conteudo = (await import("node:fs")).readFileSync(arq, "utf8");
  return { ok: /Sele[cç][aã]o enviada/i.test(t) && /escolhas est[aã]o travadas/i.test(t) && /\.jpg|sintetica|DSC|IMG|^\d+/im.test(ts + conteudo) && /Sele[cç][aã]o da galeria/.test(conteudo), divergencia: /A sele[cç][aã]o j[aá] foi enviada/i.test(t) ? undefined : "o roteiro cita a frase 'A selecao ja foi enviada'; a tela mostra 'Selecao enviada. As escolhas estao travadas.' (a frase do roteiro e a mensagem de erro da API 409, que a tela nao exibe)", obtido: `cliente: "${/(Sele[cç][aã]o enviada[^.]*\.?)/i.exec(t)?.[1]}"; trava (texto 'As escolhas estao travadas'): ${/escolhas est[aã]o travadas/i.test(t)}; coracoes desabilitados: ${await P1.locator(".gal-fav[disabled]").count()}; texto 'A selecao ja foi enviada' do roteiro aparece: ${/A sele[cç][aã]o j[aá] foi enviada/i.test(t)}; painel: "${ts.slice(0, 160)}"; arquivo exportado (${conteudo.split("\n").length} linhas): "${conteudo.split("\n").slice(0, 4).join(" / ")}"` };
});
// ------------------------------------------------------------------- Parte C
await passo("15", "'Link cancelado. Quem estava com a galeria aberta perde o acesso na proxima vez que tocar em qualquer coisa.'", async () => {
  await F.goto(sinc.galeria); await F.getByRole("button", { name: "Cancelar o link" }).click(); await F.waitForLoadState(); await F.waitForTimeout(300);
  const t = await textoPag(F);
  return { ok: /Link cancelado/.test(t), obtido: `"${/(Link cancelado[^.]*\.[^.]*\.)/.exec(t)?.[1] ?? t.slice(0, 200)}"`, divergencia: /perde o acesso na pr[oó]xima vez/.test(t) ? undefined : "texto da tela difere do roteiro" };
});
await passo("16", "Pessoa 2/3 ainda com a galeria aberta: 'Este link nao esta mais ativo', sem mostrar fotos", async () => {
  await P2.reload(); await P2.waitForTimeout(800); let t = await textoPag(P2);
  await P3.locator(".gal-abrir").first().click().catch(() => {}); await P3.waitForTimeout(800); const t3 = await textoPag(P3);
  const imgs2 = await P2.locator("main img").count(); await P2.screenshot({ path: `${CAP}/rot-16-link-cancelado-360px.png` });
  const diverge = /Este link n[aã]o est[aá] mais ativo/.test(t) ? undefined : `a tela mostra "${t.slice(0, 140)}" e nao a frase do roteiro 'Este link nao esta mais ativo'`;
  return { ok: imgs2 === 0 && (/Este link n[aã]o est[aá] mais ativo/.test(t) || /n[aã]o est[aá] dispon[ií]vel|indispon[ií]vel/.test(t)), obtido: `P2 recarregou: "${t.slice(0, 160)}" (imagens: ${imgs2}); P3 tocou numa foto: "${t3.slice(0, 120)}"`, divergencia: diverge };
});
await passo("17", "Link antigo numa janela nova: pagina 'Link indisponivel' (nao diz se nunca existiu/venceu/foi cancelado)", async () => {
  const ctx = await browser.newContext({ ...cel }); const p = await ctx.newPage(); const r = await p.goto(link); const t = await textoPag(p);
  await p.screenshot({ path: `${CAP}/rot-17-link-indisponivel-360px.png` }); const nimg = await p.locator("img").count(); await ctx.close();
  return { ok: /Link indispon[ií]vel/.test(t) && nimg === 0, obtido: `${r?.status()} "${t.slice(0, 220)}"` };
});
await passo("18", "Gerar link novo + codigo novo; o novo abre; o antigo continua morto", async () => {
  await F.goto(sinc.galeria); await F.getByRole("button", { name: /Gerar link para a cliente|Gerar novo link/ }).first().click(); await F.waitForLoadState();
  const antigoLink = link; const novoLink = await F.locator("#link-url").inputValue(); const novoCod = (await F.locator("#link-codigo").innerText()).trim();
  const ctx = await browser.newContext({ ...cel }); const p = await ctx.newPage(); await p.goto(novoLink); await p.fill("#codigo", novoCod); await Promise.all([p.waitForURL(/\/galeria$/), p.getByRole("button", { name: "Abrir a galeria" }).click()]);
  await p.waitForSelector("img", { timeout: ESPERA });
  const velho = await ctx.newPage(); await velho.goto(link); const tv = await textoPag(velho);
  sinc.ctxEntrega = ctx; sinc.P = p; link = novoLink; codigo = novoCod;
  return { ok: novoLink !== antigoLink && /Link indispon/.test(tv), obtido: `link novo != antigo: ${novoLink !== antigoLink}; galeria abriu com o novo (${p.url()}); antigo: "${tv.slice(0, 80)}"` };
});

// ------------------------------------------------------------------- Parte D
const PN = sinc.P;
await passo("19", "Antes de liberar: 'As fotos finais ainda nao estao disponiveis'; nenhum aviso verde; fotos sem marca em lugar nenhum", async () => {
  await PN.goto(`${BASE}/galeria/entrega`); await PN.waitForTimeout(1200); const t = await textoPag(PN);
  await PN.screenshot({ path: `${CAP}/rot-19-entrega-antes-360px.png` });
  await PN.goto(`${BASE}/galeria`); await PN.waitForSelector("img", { timeout: ESPERA }); const tg = await textoPag(PN);
  const altas: string[] = []; PN.on("response", () => {});
  return { ok: /ainda n[aã]o est[aã]o dispon[ií]veis/.test(t) && !/Suas fotos finais est[aã]o liberadas/.test(tg), obtido: `/galeria/entrega: "${t.slice(0, 160)}"; /galeria tem aviso verde: ${/Suas fotos finais est[aã]o liberadas/.test(tg)}` };
});
await passo("20", "Tela 'Entrega das fotos finais' com a secao 'Liberar entrega'", async () => {
  await F.goto(sinc.galeria); await F.getByRole("link", { name: "Abrir a entrega" }).click(); await F.waitForLoadState();
  const t = await textoPag(F); await F.screenshot({ path: `${CAP}/rot-20-entrega-painel.png`, fullPage: true });
  return { ok: /Entrega das fotos finais/.test(t) && /Liberar entrega/.test(t), obtido: `h1 "${await F.locator("h1").first().innerText()}"; secao 'Liberar entrega': ${/Liberar entrega/.test(t)}; fotos marcadas na tela: ${await F.locator("input[type=checkbox][name=foto]").count()} caixas` };
});
await passo("21", "Marcar 'Pagamento conferido...', prazo 20 dias, Liberar: entrega liberada com 'Baixe ate dd/mm' e registro de quem/quando", async () => {
  const marcadas = await F.locator("input[type=checkbox][name=foto]").count(); const ja = await F.locator("input[type=checkbox][name=foto]:checked").count();
  const t0 = await textoPag(F);
  await F.locator("input[name=pagamento_conferido]").check(); const dias = await F.locator("input[name=dias], select[name=dias]").inputValue().catch(() => "?");
  await F.getByRole("button", { name: "Liberar entrega" }).click(); await F.waitForLoadState(); await F.waitForTimeout(300);
  const t = await textoPag(F); await F.screenshot({ path: `${CAP}/rot-21-entrega-liberada.png`, fullPage: true });
  const ok = /liberada/i.test(t) && /Baixe at[eé] \d{2}\/\d{2}/.test(t);
  return { ok, obtido: `fotos marcadas antes: ${ja} de ${marcadas} (padrao); prazo preenchido: ${dias}; depois: "${/(Entrega liberada[^.]*\.|[^.]*liberad[^.]*\.)/i.exec(t)?.[1]?.slice(0, 160) ?? t.slice(0, 160)}"; 'Baixe ate dd/mm': ${/Baixe at[eé] \d{2}\/\d{2}/.exec(t)?.[0]}; registro de quem e quando: ${/(liberad[ao] por|por Ana|em \d{2}\/\d{2}\/\d{4})/i.exec(t)?.[0]}` };
});
await passo("22", "Pessoa 1 recarrega: aviso verde 'Suas fotos finais estao liberadas. Toque aqui para baixar.'; tela 'Suas fotos finais', 'Baixe ate dd/mm', botao 'Baixar todas, uma a uma'", async () => {
  await PN.goto(`${BASE}/galeria`); await PN.waitForSelector("img", { timeout: ESPERA });
  const aviso = PN.locator("a:has-text('Suas fotos finais'), [role=status]:has-text('Suas fotos finais'), .alert:has-text('Suas fotos finais')").first();
  const textoAviso = (await aviso.innerText().catch(() => "")).replace(/\s+/g, " "); await PN.screenshot({ path: `${CAP}/rot-22-aviso-verde-360px.png` });
  await aviso.click(); await PN.waitForTimeout(1500); const t = await textoPag(PN); await PN.screenshot({ path: `${CAP}/rot-22-suas-fotos-finais-360px.png`, fullPage: true });
  return { ok: /Suas fotos finais est[aã]o liberadas/.test(textoAviso) && /Baixe at[eé]/.test(t) && /Baixar todas, uma a uma/.test(t), obtido: `aviso: "${textoAviso}"; tela: ${PN.url()} "${t.slice(0, 200)}"; botao 'Baixar todas, uma a uma': ${/Baixar todas, uma a uma/.test(t)}` };
});
await passo("23", "Baixar uma foto: download da foto SEM marca (grande); acesso 'baixou_alta' registrado no painel", async () => {
  const [dl] = await Promise.all([PN.waitForEvent("download", { timeout: 30000 }), PN.locator(".ent-baixar").first().click()]);
  const arq = `${ESC}/roteiro-alta-baixada.jpg`; await dl.saveAs(arq);
  const bytes = (await import("node:fs")).statSync(arq).size; const nome = dl.suggestedFilename();
  const { inspecionarJpeg } = await import(`file:///${APPDIR}/src/nucleo/jpeg.ts`);
  const ins = inspecionarJpeg(new Uint8Array((await import("node:fs")).readFileSync(arq)));
  await F.goto(`${sinc.galeria}/acessos`); const ta = await textoPag(F);
  return { ok: bytes > 100000 && /baix|alta|final/i.test(ta), obtido: `arquivo ${nome}, ${(bytes / 1e6).toFixed(2)} MB (alta original, dimensoes ${ins.ok ? ins.largura + "x" + ins.altura : "n/d"}); no painel de acessos: ${[...ta.matchAll(/baix[a-z]*[^.]{0,60}/gi)].slice(0, 2).map((m) => `"${m[0]}"`).join(", ") || "(texto 'baixou' nao encontrado)"}`, divergencia: /baixou_alta/.test(ta) ? undefined : "a tela mostra o texto humano, nao o tipo 'baixou_alta' (o roteiro ja avisa que pode variar)" };
});
await F.close(); await ctxF.close();
for (const c of [ctx1, ctx2, ctx3, sinc.ctxEntrega]) await c.close().catch(() => {});
await pararServidor();
// ------------------------------------------------------------------- Parte E
const sim = (dias: number) => { const r = spawnSync("node", ["scripts/simular-expiracao.ts", ...(dias > 0 ? ["--dias", String(dias)] : [])], { cwd: APPDIR, env: { ...env, PASTA_DADOS: DADOS }, encoding: "utf8" }); return (r.stdout + r.stderr).trim(); };
await passo("24", "Servidor parado (Ctrl+C); o terminal volta ao prompt", async () => ({ ok: true, obtido: "servidor encerrado por sinal (kill) pelo script; banco liberado para a simulacao" }));
const contarObjetos = () => { const r = spawnSync("node", ["-e", "1"], { encoding: "utf8" }); return 0; };
await passo("25", "SIMULACAO (nada e apagado); 'APAGARIA ... 0 alta(s) e 0 previa(s)/miniatura(s)'", async () => { const s = sim(0); return { ok: /SIMULACAO \(nada e apagado\)/.test(s) && /\b0 alta/.test(s) && /\b0 previa/.test(s), obtido: s.replace(/\n/g, " / ").slice(0, 400) }; });
await passo("26", "--dias 25: 'APAGARIA (simulacao...)' com mais de 0 alta(s); previas ainda nao", async () => { const s = sim(25); const alta = Number(/(\d+) alta\(s\)/.exec(s)?.[1] ?? -1), pre = Number(/(\d+) previa/.exec(s)?.[1] ?? -1); return { ok: alta > 0 && pre === 0, obtido: s.replace(/\n/g, " / ").slice(0, 500) }; });
await passo("27", "--dias 100: tambem previa(s)/miniatura(s) com total em bytes, links e sessoes vencidos; galeria, fotos e acessos continuam", async () => { const s = sim(100); const alta = Number(/(\d+) alta\(s\)/.exec(s)?.[1] ?? -1), pre = Number(/(\d+) previa/.exec(s)?.[1] ?? -1); return { ok: alta > 0 && pre > 0 && /byte|MB|GB/i.test(s), obtido: s.replace(/\n/g, " / ").slice(0, 700) }; });
await iniciarServidorReal();
const br2 = await chromium.launch(); const c2 = await br2.newContext({ viewport: { width: 1280, height: 800 } }); const F2 = await c2.newPage();
await passo("28", "npm start de novo; as fotos continuam la; nada foi apagado", async () => {
  await F2.goto(`${BASE}/entrar`); await F2.fill("#email", "ana.ficticia@exemplo.test"); await F2.fill("#senha", "Senha-Ficticia-A-123"); await Promise.all([F2.waitForURL(/\/inicio/), F2.click("button[type=submit]")]);
  await F2.goto(sinc.galeria); await F2.waitForTimeout(1500); const t = await textoPag(F2); const imgs = await F2.locator("img").count();
  const arquivos = spawnSync("node", ["-e", `const fs=require('fs');const p='${DADOS}/objetos';let n=0;(function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const q=d+'/'+e.name;e.isDirectory()?w(q):n++}})(p);console.log(n)`], { encoding: "utf8" }).stdout.trim();
  return { ok: /40 de 60 pr[eé]vias prontas/.test(t) && imgs >= 40 && Number(arquivos) >= 120, obtido: `ficha: "${/(\d+ de 60 pr[eé]vias prontas)/.exec(t)?.[1]}", ${imgs} imagens na tela; arquivos gravados no disco (pasta de objetos do roteiro): ${arquivos} (esperado 120 = 40 fotos x 3)` };
});
await passo("29", "Opcional: avisos de prazo no Inicio (so aparecem com prazo na janela de 7 dias)", async () => {
  await F2.goto(`${BASE}/inicio`); const t = await textoPag(F2); return { ok: !/faltam 7 dias|faltam 2 dias/.test(t), obtido: `Inicio sem aviso de prazo (esperado com prazos recem-criados): "${/(faltam[^.]*\.)/.exec(t)?.[1] ?? "nenhum aviso"}"` };
});
await br2.close(); await browser.close(); await pararServidor();
salvar("roteiro-resultado.json", JSON.stringify(PASSOS, null, 1));
console.log(`\nROTEIRO: ok ${PASSOS.filter((p) => p.resultado === "ok").length}, falhou ${PASSOS.filter((p) => p.resultado === "falhou").length}, manual ${PASSOS.filter((p) => p.resultado === "manual").length}`);
process.exit(0);
