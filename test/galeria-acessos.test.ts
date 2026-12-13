// G11 (TSK-0063): registro de acessos, aparelhos distintos, alerta e painel "Protecao desta galeria", pelas ROTAS REAIS (HTTP em memoria). Dados ficticios.
import test from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { COOKIE_APARELHO, abrirSessao, abrirSessaoCompleta, api, cenario, gerarLink, publicada } from "./ajuda-cliente.ts";
import { aparelhoDoLink, classificarAparelho } from "../src/nucleo/galeria-cliente.ts";
import { TEXTO_O_QUE_NAO_FAZ } from "../src/nucleo/galeria-acessos.ts";
import { resumoToken } from "../src/nucleo/autenticacao.ts";

const FRASE_HONESTA = "o site não impede print nem foto da tela";
const UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const UA_WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const UA_IPAD = "Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1";
const UA_ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const UA_ANDROID_CELULAR = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";

const painel = async (app: Awaited<ReturnType<typeof montarApp>>, galeriaId: string, sufixo = "", cookie = app.cookieA) => {
  const r = await app.pedir(`/galerias/${galeriaId}${sufixo}`, { cookie });
  return { status: r.status, texto: await r.text() };
};

// ---------------------------------------------------------------------------------------------
// Aparelho: cookie proprio, tipo, sem dado pessoal
// ---------------------------------------------------------------------------------------------
test("classificarAparelho: so a CLASSE (celular, tablet, computador, desconhecido); o texto do navegador nao e usado alem disso", () => {
  assert.equal(classificarAparelho(UA_IPHONE), "celular");
  assert.equal(classificarAparelho(UA_ANDROID_CELULAR), "celular");
  assert.equal(classificarAparelho(UA_IPAD), "tablet");
  assert.equal(classificarAparelho(UA_ANDROID_TABLET), "tablet");
  assert.equal(classificarAparelho(UA_WINDOWS), "computador");
  assert.equal(classificarAparelho("curl/8.0"), "desconhecido");
  assert.equal(classificarAparelho(""), "desconhecido");
  assert.equal(classificarAparelho(null), "desconhecido");
  assert.equal(classificarAparelho("x".repeat(100000)), "desconhecido");
});

test("aparelho: cookie PROPRIO (HttpOnly, aleatorio), o mesmo aparelho reabrindo NAO vira aparelho novo; o banco guarda so um resumo ligado ao link", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 1 });
  const l = await gerarLink(app, g.galeriaId);
  const a = await abrirSessaoCompleta(app, l, { userAgent: UA_IPHONE });
  assert.equal(a.status, 303);
  const setAparelho = a.setCookie.find((c) => c.startsWith(`${COOKIE_APARELHO}=`))!;
  assert.match(setAparelho, /^galeria_aparelho=[0-9a-f]{32}; HttpOnly; SameSite=Lax; Path=\/; Max-Age=\d+$/);
  assert.notEqual(COOKIE_APARELHO, "galeria_sessao");
  // o mesmo aparelho reabre o link 4 vezes (sessao nova a cada vez): continua UM aparelho
  let sessaoAtual = a.sessao!;
  for (let i = 0; i < 4; i++) {
    const r = await abrirSessaoCompleta(app, l, { aparelho: a.aparelho, sessaoAnterior: sessaoAtual, userAgent: UA_IPHONE });
    assert.equal(r.status, 303);
    assert.equal(r.aparelho, a.aparelho, "o cookie do aparelho e o mesmo");
    sessaoAtual = r.sessao!;
  }
  const distintos = await app.priv<{ aparelho_id: string }>("select distinct aparelho_id from acesso_galeria");
  assert.equal(distintos.length, 1);
  // o valor do cookie NAO e o que esta no banco (resumo ligado ao link: nao serve para ligar duas galerias)
  const [{ token_hash }] = await app.priv<{ token_hash: string }>("select token_hash from galeria_link");
  assert.notEqual(distintos[0].aparelho_id, a.aparelho);
  assert.equal(distintos[0].aparelho_id, await aparelhoDoLink(token_hash, a.aparelho!));
  assert.equal(distintos[0].aparelho_id.length, 32);
  // valor invalido de cookie: ignorado, nasce um novo (nunca entra no banco)
  const r2 = await abrirSessaoCompleta(app, l, { aparelho: "'; drop table x; --" });
  assert.equal(r2.status, 303);
  assert.match(r2.aparelho ?? "", /^[0-9a-f]{32}$/);
  assert.equal((await app.priv<{ n: number }>("select count(distinct aparelho_id)::int as n from acesso_galeria"))[0].n, 2);
  // o tipo de aparelho (classe) vai para o registro e para a sessao; o texto do navegador, nao
  const tipos = await app.priv<{ tipo_aparelho: string }>("select distinct tipo_aparelho from acesso_galeria order by 1");
  assert.deepEqual(tipos.map((t) => t.tipo_aparelho), ["celular", "desconhecido"]);
});

// ---------------------------------------------------------------------------------------------
// Nenhum IP, nenhum texto do navegador
// ---------------------------------------------------------------------------------------------
test("sem IP: nenhuma coluna de IP/navegador no esquema e nenhum IP nem User-Agent nos registros (teste com cabecalhos de rede e navegador)", async () => {
  const app = await montarApp();
  const colunas = await app.priv<{ t: string; c: string }>(
    `select table_name as t, column_name as c from information_schema.columns where table_schema = 'public'
      and table_name in ('acesso_galeria', 'sessao_cliente', 'galeria_link', 'favorito', 'selecao_envio', 'auditoria', 'galeria', 'foto', 'objeto')`);
  assert.ok(colunas.length > 40);
  for (const { t, c } of colunas) assert.ok(!/(^|_)(ip|ips|addr|address|remote|forwarded|xff|user_?agent|ua|agente|navegador|host)($|_)/i.test(c), `coluna suspeita: ${t}.${c}`);
  const g = await publicada(app, { fotos: 2 });
  const l = await gerarLink(app, g.galeriaId);
  const IP = "203.0.113.77";
  const UA_UNICO = "Mozilla/5.0 (Linux; Android 14; MarcadorUnico-9F3) Mobile";
  const abertura = await abrirSessaoCompleta(app, l, { userAgent: UA_UNICO, extras: { "x-forwarded-for": IP, "x-real-ip": IP, forwarded: `for=${IP}`, "cf-connecting-ip": IP } });
  assert.equal(abertura.status, 303);
  const cabecalhos = { "user-agent": UA_UNICO, "x-forwarded-for": IP, "x-real-ip": IP };
  const post = (corpo: unknown, rota: string) => app.pedirCru(`/api/v1/cliente/${rota}`, { metodo: "POST", cookie: abertura.cookie, tipo: "application/json", corpo: JSON.stringify(corpo), cabecalhos });
  assert.equal((await post({ tipo: "viu_galeria" }, "eventos")).status, 201);
  assert.equal((await post({ tipo: "abriu_foto", foto_id: g.fotos[0] }, "eventos")).status, 201);
  assert.equal((await post({ foto_id: g.fotos[0], favorita: true }, "favoritos")).status, 200);
  assert.equal((await post({}, "selecao")).status, 201);
  await abrirSessaoCompleta(app, l, { extras: { "x-forwarded-for": IP }, userAgent: UA_UNICO }); // aparelho novo
  // erro de codigo tambem e registrado, sem IP
  await app.pedir(l.caminho, { metodo: "POST", campos: { codigo: "000000" } });
  const tudo = JSON.stringify([
    await app.priv("select * from acesso_galeria"), await app.priv("select * from sessao_cliente"), await app.priv("select * from galeria_link"),
    await app.priv("select * from favorito"), await app.priv("select * from selecao_envio"), await app.priv("select * from auditoria"),
  ]);
  for (const proibido of [IP, "MarcadorUnico", "203.0.113", "127.0.0.1", "Mozilla"]) assert.ok(!tudo.includes(proibido), `"${proibido}" apareceu no banco`);
  const tiposRegistro = new Set((await app.priv<{ tipo: string }>("select tipo from acesso_galeria")).map((x) => x.tipo));
  for (const t of ["abriu_link", "viu_galeria", "abriu_foto", "favoritou", "enviou_selecao"]) assert.ok(tiposRegistro.has(t), t);
});

// ---------------------------------------------------------------------------------------------
// Registro sem edicao
// ---------------------------------------------------------------------------------------------
test("registro sem edicao: nenhum papel da aplicacao tem UPDATE/DELETE/TRUNCATE em acesso_galeria e os gatilhos recusam ate o dono do banco", async () => {
  const { app, g } = await cenario({ fotos: 1 });
  for (const papel of ["app_rls", "app_cliente"]) {
    for (const priv of ["UPDATE", "DELETE", "TRUNCATE"]) {
      const [r] = await app.priv<{ ok: boolean }>("select has_table_privilege($1, 'acesso_galeria', $2) as ok", [papel, priv]);
      assert.equal(r.ok, false, `${papel} nao pode ${priv}`);
    }
  }
  assert.equal((await app.priv<{ ok: boolean }>("select has_table_privilege('app_cliente', 'acesso_galeria', 'SELECT') as ok"))[0].ok, false, "a cliente nem le o registro");
  const antes = (await app.priv<{ n: number }>("select count(*)::int as n from acesso_galeria"))[0].n;
  assert.ok(antes >= 1);
  // pelas duas portas da aplicacao
  await assert.rejects(app.banco.comEstudio(app.estudioA, (tx) => tx.executar("update acesso_galeria set tipo = 'abriu_foto'")));
  await assert.rejects(app.banco.comEstudio(app.estudioA, (tx) => tx.executar("delete from acesso_galeria")));
  await assert.rejects(app.banco.comGaleria(app.estudioA, g.galeriaId, (tx) => tx.executar("update acesso_galeria set tipo = 'abriu_foto'")));
  await assert.rejects(app.banco.comGaleria(app.estudioA, g.galeriaId, (tx) => tx.executar("delete from acesso_galeria")));
  // ate o dono do banco (superusuario) e barrado pelos gatilhos
  await assert.rejects(app.priv("update acesso_galeria set tipo = 'abriu_foto'"), /somente|insercao|historico|nao/i);
  await assert.rejects(app.priv("delete from acesso_galeria"), /somente|insercao|historico|nao/i);
  await assert.rejects(app.banco.transacaoPrivilegiada((tx) => tx.executar("truncate acesso_galeria")), /somente|insercao|historico|nao/i);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from acesso_galeria"))[0].n, antes);
  // nem pela tela: nenhuma rota de painel muda ou apaga registro (so GET nas paginas de acessos)
  for (const sufixo of ["acessos", "protecao"]) {
    const r = await app.pedir(`/galerias/${g.galeriaId}/${sufixo}`, { metodo: "POST", cookie: app.cookieA, campos: {} });
    assert.equal(r.status, 405);
  }
  const html = (await painel(app, g.galeriaId, "/acessos")).texto;
  assert.ok(!/<form[^>]*acessos/.test(html) && !/>(Apagar|Excluir|Editar)</.test(html), "sem botao de editar ou apagar registro");
});

// ---------------------------------------------------------------------------------------------
// Linha do tempo
// ---------------------------------------------------------------------------------------------
test("linha do tempo: eventos em ordem (abriu_link, viu_galeria, abriu_foto, favoritou, enviou_selecao), com aparelho e foto", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 2, prefixo: "DSC" });
  const l = await gerarLink(app, g.galeriaId);
  const a = await abrirSessaoCompleta(app, l, { userAgent: UA_IPHONE });
  const eventos = (tipo: string, foto?: string) => api(app, "eventos", { metodo: "POST", cookie: a.cookie, corpo: foto ? { tipo, foto_id: foto } : { tipo } });
  assert.equal((await eventos("viu_galeria")).status, 201);
  assert.equal((await eventos("abriu_foto", g.fotos[1])).status, 201);
  assert.equal((await api(app, "favoritos", { metodo: "POST", cookie: a.cookie, corpo: { foto_id: g.fotos[1], favorita: true } })).status, 200);
  assert.equal((await api(app, "selecao", { metodo: "POST", cookie: a.cookie })).status, 201);
  const { status, texto } = await painel(app, g.galeriaId, "/acessos");
  assert.equal(status, 200);
  const itens = [...texto.matchAll(/<li><time datetime="[^"]+">[^<]+<\/time><span>([^<]+)<\/span><\/li>/g)].map((m) => m[1]);
  assert.equal(itens.length, 5);
  const esperado = ["Abriu o link e entrou na galeria", "Viu a galeria", "Abriu uma foto (foto 2: DSC_0002.jpg)", "Escolheu uma foto (foto 2: DSC_0002.jpg)", "Enviou a seleção"];
  esperado.forEach((e, i) => assert.ok(itens[i].startsWith(e), `${i}: "${itens[i]}" deveria comecar com "${e}"`));
  for (const i of itens) assert.match(i, /Aparelho 1 \(celular\)$/);
  assert.match(texto, /O registro não pode ser editado nem apagado/);
  assert.match(texto, /Não há IP, nome nem dado pessoal/);
  const ordem = await app.priv<{ id: string; tipo: string }>("select id, tipo from acesso_galeria order by id");
  assert.deepEqual(ordem.map((x) => x.tipo), ["abriu_link", "viu_galeria", "abriu_foto", "favoritou", "enviou_selecao"]);
  // nada sensivel: nem o token do link nem o identificador cru do aparelho
  const [{ aparelho_id }] = await app.priv<{ aparelho_id: string }>("select aparelho_id from acesso_galeria limit 1");
  assert.ok(!texto.includes(aparelho_id));
  assert.ok(!texto.includes(l.caminho.split("/g/")[1]));
});

// ---------------------------------------------------------------------------------------------
// Alerta de aparelhos
// ---------------------------------------------------------------------------------------------
test("alerta: com 5 aparelhos NAO aparece; com 6 aparece na ficha, nos acessos e na protecao; Revogar e Novo link funcionam a partir do alerta", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 1 });
  const l = await gerarLink(app, g.galeriaId);
  const sessoes: string[] = [];
  for (let i = 0; i < 5; i++) sessoes.push((await abrirSessaoCompleta(app, l, { userAgent: i % 2 ? UA_IPHONE : UA_WINDOWS })).cookie);
  for (const sufixo of ["", "/acessos", "/protecao"]) assert.ok(!(await painel(app, g.galeriaId, sufixo)).texto.includes("alerta-aparelhos"), `5 aparelhos: sem alerta em "${sufixo}"`);
  assert.match((await painel(app, g.galeriaId, "/acessos")).texto, /<strong>5<\/strong> aparelhos distintos abriram o link atual/);
  sessoes.push((await abrirSessaoCompleta(app, l, { userAgent: UA_ANDROID_TABLET })).cookie); // 6o aparelho
  for (const sufixo of ["", "/acessos", "/protecao"]) {
    const t = (await painel(app, g.galeriaId, sufixo)).texto;
    assert.ok(t.includes('id="alerta-aparelhos"'), `6 aparelhos: alerta em "${sufixo}"`);
    assert.match(t, /Este link foi aberto em 6 aparelhos diferentes/);
    assert.match(t, /acima de 5 aparelhos/);
    assert.match(t, new RegExp(`<form method="post" action="/galerias/${g.galeriaId}/link/revogar"><button class="btn btn-danger" type="submit">Revogar</button>`));
    assert.match(t, new RegExp(`<form method="post" action="/galerias/${g.galeriaId}/link"><button class="btn" type="submit">Novo link</button>`));
  }
  assert.match((await painel(app, g.galeriaId, "/acessos")).texto, /\(2 celular, 3 computador, 1 tablet\)|\(\d \w+/);

  // NOVO LINK a partir do alerta: o link antigo perde o acesso, o alerta some e a conta recomeca
  const novo = await app.pedir(`/galerias/${g.galeriaId}/link`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  assert.equal(novo.status, 200);
  const corpoNovo = await novo.text();
  const urlNova = /id="link-url"[^>]*value="([^"]+)"/.exec(corpoNovo)![1];
  const codigoNovo = /id="link-codigo">(\d{6})</.exec(corpoNovo)![1];
  for (const c of sessoes) assert.equal((await api(app, "galeria", { cookie: c })).status, 401, "sessoes do link antigo caem");
  assert.ok(!(await painel(app, g.galeriaId)).texto.includes("alerta-aparelhos"), "alerta some depois do novo link");
  assert.match((await painel(app, g.galeriaId, "/acessos")).texto, /Ninguém abriu o link atual ainda|<strong>0<\/strong>/);
  const cNova = await abrirSessao(app, { caminho: new URL(urlNova).pathname, codigo: codigoNovo });
  assert.equal((await api(app, "galeria", { cookie: cNova })).status, 200);

  // REVOGAR a partir do alerta: com 6 aparelhos no link novo
  for (let i = 0; i < 5; i++) await abrirSessaoCompleta(app, { caminho: new URL(urlNova).pathname, codigo: codigoNovo });
  assert.ok((await painel(app, g.galeriaId)).texto.includes("alerta-aparelhos"), "alerta de novo com 6 aparelhos no link novo");
  const rev = await app.pedir(`/galerias/${g.galeriaId}/link/revogar`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  assert.equal(rev.status, 303);
  assert.equal((await api(app, "galeria", { cookie: cNova })).status, 401, "revogar derruba as sessoes");
  const depois = await painel(app, g.galeriaId);
  assert.ok(!depois.texto.includes("alerta-aparelhos"), "sem link ativo nao ha o que revogar: o alerta sai");
  assert.match(depois.texto, /Link cancelado/);
});

test("alerta configuravel (galeriaCliente.alertaAparelhos) e o teto de sessoes vem DEPOIS do alerta", async () => {
  const app = await montarApp({ galeriaCliente: { alertaAparelhos: 2 } });
  const g = await publicada(app, { fotos: 1 });
  const l = await gerarLink(app, g.galeriaId);
  await abrirSessaoCompleta(app, l); await abrirSessaoCompleta(app, l);
  assert.ok(!(await painel(app, g.galeriaId)).texto.includes("alerta-aparelhos"), "2 aparelhos com limiar 2: ainda sem alerta");
  await abrirSessaoCompleta(app, l);
  assert.ok((await painel(app, g.galeriaId)).texto.includes("alerta-aparelhos"), "3 aparelhos com limiar 2: alerta");
  assert.match((await painel(app, g.galeriaId, "/protecao")).texto, /acima de 2 aparelhos/);
  // a ordem dos limites: o alerta (padrao 5) dispara com 6 aparelhos, a recusa (teto) so na 11a sessao
  const app2 = await montarApp();
  const g2 = await publicada(app2, { fotos: 1 });
  const l2 = await gerarLink(app2, g2.galeriaId);
  for (let i = 0; i < 6; i++) assert.equal((await abrirSessaoCompleta(app2, l2)).status, 303);
  assert.ok((await painel(app2, g2.galeriaId)).texto.includes("alerta-aparelhos"), "alerta no 6o aparelho, antes de qualquer recusa");
  assert.equal((await abrirSessaoCompleta(app2, l2)).status, 303, "7o ainda entra");
});

test("quem so ERROU o codigo nao conta como aparelho (e aparece como 'codigos incorretos')", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 1 });
  const l = await gerarLink(app, g.galeriaId);
  for (let i = 0; i < 3; i++) await app.pedir(l.caminho, { metodo: "POST", campos: { codigo: "000000" === l.codigo ? "111111" : "000000" } });
  const t = (await painel(app, g.galeriaId, "/acessos")).texto;
  assert.match(t, /<strong>0<\/strong> aparelhos distintos abriram/);
  assert.match(t, /Códigos incorretos digitados: 3/);
});

// ---------------------------------------------------------------------------------------------
// Painel "Protecao desta galeria"
// ---------------------------------------------------------------------------------------------
test("painel Protecao desta galeria: lista o que esta ativo e 'O que a protecao nao faz' com texto copiavel e a frase honesta", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 2 });
  const l = await gerarLink(app, g.galeriaId);
  await abrirSessao(app, l);
  const { status, texto } = await painel(app, g.galeriaId, "/protecao");
  assert.equal(status, 200);
  assert.match(texto, /<h1>Proteção desta galeria<\/h1>/);
  const ativos = [...texto.matchAll(/<li><span class="chip st-(?:confirmado|faltou)"><span aria-hidden="true">[✓✕]<\/span> (Ativo|Desligado)<\/span> <strong>([^<]+)\.<\/strong>/g)].map((m) => `${m[2]}:${m[1]}`);
  for (const esperado of ["Marca d'água:Ativo", "Prévia reduzida:Ativo", "Link temporário:Ativo", "Código de 6 números:Ativo", "Sessão por aparelho:Ativo", "Alerta de aparelhos:Ativo",
    "Registro de acessos:Ativo", "Arquivos com prazo:Ativo", "Seleção travada:Ativo", "Botão direito e arrastar desligados:Ativo"]) {
    assert.ok(ativos.includes(esperado.replace("'", "&#39;")) || ativos.includes(esperado), `falta "${esperado}" (achei: ${ativos.join(" | ")})`);
  }
  assert.match(texto, /Marca d&#39;água\.<\/strong>/);
  assert.match(texto, /Texto "Marca Ficticia #ABC123", intensidade 40 de 100/);
  assert.match(texto, /até \d{2}\/\d{2}\/\d{4}/, "validade do link");
  assert.match(texto, /no máximo 10 aparelhos/);
  // "O que a protecao nao faz": titulo + texto copiavel (textarea somente leitura) + botao de copiar (JS externo)
  assert.match(texto, /<h2 id="h-nao">O que a proteção não faz<\/h2>/);
  const area = /<textarea class="protecao-texto" id="protecao-texto" readonly rows="12">([\s\S]*?)<\/textarea>/.exec(texto);
  assert.ok(area, "texto copiavel numa area somente leitura");
  const conteudo = area![1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  assert.equal(conteudo, TEXTO_O_QUE_NAO_FAZ);
  assert.ok(conteudo.toLowerCase().includes(FRASE_HONESTA), "inclui 'o site não impede print nem foto da tela'");
  assert.match(texto, /data-copiar="protecao-texto"/);
  assert.match(texto, /<script src="\/assets\/copiar\.js" defer><\/script>/);
  const js = await app.pedir("/assets/copiar.js");
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type") ?? "", /javascript/);
  assert.ok(!/<script>(?!<)/.test(texto.replace(/<script src="[^"]+" defer><\/script>/g, "")), "sem script inline");
  // reflete o estado real: sem codigo e sem link ativo
  await app.pedir(`/galerias/${g.galeriaId}/editar`, { metodo: "POST", cookie: app.cookieA, campos: { titulo: "Gestante - Mariana", texto_marca: "Marca Ficticia #ABC123", intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90" } });
  const sem = (await painel(app, g.galeriaId, "/protecao")).texto;
  assert.match(sem, /Desligado<\/span> <strong>Código de 6 números\./);
  assert.match(sem, /Desligado<\/span> <strong>Link temporário\./);
  assert.match(sem, /Não há link ativo agora/);
});
