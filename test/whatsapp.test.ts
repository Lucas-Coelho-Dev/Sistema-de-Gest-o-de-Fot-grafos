// US-E1-10 (TSK-0028): mensagens por link wa.me. Numero so com digitos e codigo do pais; acentos e quebras de linha codificados;
// aviso de variavel sem dado; nada enviado pelo sistema; dado de saude nunca entra. Dados ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { montarApp } from "./ajuda-app.ts";
import { linkWhatsapp, montarMensagemEnsaio } from "../src/nucleo/whatsapp.ts";
import { MODELOS_PADRAO, VARIAVEIS, renderizarModelo, validarModelo } from "../src/nucleo/modelos-mensagem.ts";

type App = Awaited<ReturnType<typeof montarApp>>;
const CONFIG = { nome: "Estudio Ficticio A", endereco: "Rua das Flores, 10", modelos: MODELOS_PADRAO };
const ENSAIO = { cliente_nome: "Mariana Souza", cliente_whatsapp: "5511900000101", inicio: "2026-12-14T12:30:00Z", local_tipo: "estudio" as const, endereco: null };

test("criterio 4: link wa.me com numero so com digitos e codigo do pais; acentos e quebras de linha codificados", () => {
  const l = linkWhatsapp("5511900000101", "Olá, João!\nÀs 09:00 — café & pão? 100% #1\r\nFim")!;
  assert.match(l, /^https:\/\/wa\.me\/5511900000101\?text=/);
  assert.equal(l, "https://wa.me/5511900000101?text=Ol%C3%A1%2C%20Jo%C3%A3o!%0A%C3%80s%2009%3A00%20%E2%80%94%20caf%C3%A9%20%26%20p%C3%A3o%3F%20100%25%20%231%0AFim");
  assert.equal(decodeURIComponent(l.split("?text=")[1]), "Olá, João!\nÀs 09:00 — café & pão? 100% #1\nFim");
  assert.ok(!/[\s\n"<>]/.test(l)); // nenhum espaco, quebra ou aspas cruas
  // o numero vira so digitos (mascara, +, espacos)
  assert.match(linkWhatsapp("+55 (11) 90000-0101", "oi")!, /^https:\/\/wa\.me\/5511900000101\?text=oi$/);
  assert.match(linkWhatsapp("551140001234", "oi")!, /wa\.me\/551140001234\?/); // fixo (10 digitos) tambem e aceito pelo padrao do cadastro
  // numero invalido nunca gera link
  for (const ruim of ["", "123", "11900000101", "5511abc", "5511900000101900", "../../x"]) assert.equal(linkWhatsapp(ruim, "oi"), null, ruim);
});

test("criterio 1 e 3: mensagem do ensaio usa data/hora de Sao Paulo, local certo e modelo editavel", () => {
  const m = montarMensagemEnsaio("confirmar", ENSAIO, CONFIG);
  assert.equal(m.texto, "Olá, Mariana Souza! Seu ensaio no Estudio Ficticio A está agendado para 14/12/2026 às 09:30, em Rua das Flores, 10. Pode confirmar presença?");
  assert.deepEqual(m.faltando, []);
  assert.ok(m.link!.startsWith("https://wa.me/5511900000101?text=Ol%C3%A1%2C%20Mariana%20Souza"));
  const ext = montarMensagemEnsaio("lembrar", { ...ENSAIO, local_tipo: "externo", endereco: "Parque Central\nPortao 2" }, CONFIG);
  assert.match(ext.texto, /Oi, Mariana Souza! Passando para lembrar do seu ensaio em 14\/12\/2026 às 09:30, em Parque Central, Portao 2\./);
  const custom = montarMensagemEnsaio("lembrar", ENSAIO, { ...CONFIG, modelos: { ...MODELOS_PADRAO, lembrar: "Linha 1\nLinha 2 {hora}" } });
  assert.equal(custom.texto, "Linha 1\nLinha 2 09:30");
  assert.ok(custom.link!.includes("Linha%201%0ALinha%202%2009%3A30"));
});

test("criterio 3: variavel sem dado e avisada e fica visivel no texto (estudio sem endereco)", () => {
  const m = montarMensagemEnsaio("confirmar", ENSAIO, { ...CONFIG, endereco: null });
  assert.deepEqual(m.faltando, ["local"]);
  assert.match(m.texto, /em \{local\}\./);
});

test("QA: nome da cliente com {hora} aparece literal e NAO e reexpandido", () => {
  const m = montarMensagemEnsaio("confirmar", { ...ENSAIO, cliente_nome: "Ana {hora} {data} {local}" }, CONFIG);
  assert.ok(m.texto.startsWith("Olá, Ana {hora} {data} {local}! "));
  assert.match(m.texto, /14\/12\/2026 às 09:30, em Rua das Flores, 10/);
  assert.equal(m.texto.split("{hora}").length - 1, 1); // so a do nome, uma vez
  assert.deepEqual(m.faltando, []);
  assert.equal(renderizarModelo("{nome_cliente} {hora}", { nome_cliente: "{hora}", hora: "09:00" }).texto, "{hora} 09:00");
  assert.equal(decodeURIComponent(m.link!.split("?text=")[1]), m.texto);
});

test("dado de saude NUNCA entra em variavel de mensagem (conjunto fechado, modelo recusa variavel de saude, codigo sem acesso)", async () => {
  assert.deepEqual([...VARIAVEIS], ["nome_cliente", "data", "hora", "local", "nome_estudio"]);
  for (const v of ["semanas_gestacao", "data_prevista_parto", "observacoes_saude", "saude", "observacoes", "filhos"]) {
    const r = validarModelo(`Oi {nome_cliente}, {${v}}`, "confirmar");
    assert.ok(!r.ok && r.erro.includes("variável desconhecida"), v);
  }
  // a funcao que monta a mensagem so recebe nome, whatsapp, inicio, local e endereco; o codigo nao toca em saude
  const fonte = ["../src/nucleo/whatsapp.ts", "../src/web/rotas-mensagens.ts"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
  assert.ok(!/saude|semanas|gestacao|parto|observacoes_saude|from cliente\b/i.test(fonte.replace(/\/\/.*$/gm, "").replace(/\/\*[^]*?\*\//g, "")));
  // ponta a ponta: mesmo com dado de saude, filhos e observacoes cadastrados, a mensagem nao os contem
  const app = await montarApp();
  const [c] = await app.priv<{ id: string }>("insert into cliente(estudio_id, nome, whatsapp, observacoes, ficticio) values ($1, 'Mariana Souza', '5511900000101', 'OBS-RESERVADA-XYZ', true) returning id", [app.estudioA]);
  await app.priv("insert into cliente_saude(estudio_id, cliente_id, semanas_gestacao, observacoes_saude) values ($1, $2, 33, 'SAUDE-RESERVADA-XYZ')", [app.estudioA, c.id]);
  await app.priv("insert into cliente_filho(estudio_id, cliente_id, nome) values ($1, $2, 'FILHO-RESERVADO-XYZ')", [app.estudioA, c.id]);
  const id = await ensaio(app, app.estudioA, app.usuarioA, c.id, "2026-12-14T12:30:00Z");
  await app.banco.comEstudio(app.estudioA, (tx) => tx.executar("update ensaio set observacoes = 'OBS-ENSAIO-XYZ' where id = $1", [id]));
  const t = await (await app.pedir(`/ensaios/${id}/mensagem/confirmar`, { cookie: app.cookieA })).text();
  assert.ok(!/RESERVADA|OBS-ENSAIO|33 semanas/.test(t));
});

async function ensaio(app: App, estudio: string, usuario: string, clienteId: string, inicio: string, local = "estudio", endereco: string | null = null): Promise<string> {
  const [e] = await app.priv<{ id: string }>(
    "insert into ensaio(estudio_id, cliente_id, tipo, inicio, fim, duracao_min, local_tipo, endereco, status, ficticio) values ($1, $2, 'familia', $3::timestamptz, $3::timestamptz + interval '60 minutes', 60, $4, $5, 'aguardando_sinal', true) returning id",
    [estudio, clienteId, inicio, local, endereco]);
  await app.priv("insert into ensaio_status_historico(estudio_id, ensaio_id, status, registrado_por) values ($1, $2, 'aguardando_sinal', $3)", [estudio, e.id, usuario]);
  return e.id;
}

test("telas: botoes na ficha, mensagem escapada, link wa.me sem envio automatico, aviso antes de abrir, login obrigatorio", async () => {
  const app = await montarApp();
  const [c] = await app.priv<{ id: string }>("insert into cliente(estudio_id, nome, whatsapp, ficticio) values ($1, 'Mariana <i>Souza</i> {hora}', '5511900000101', true) returning id", [app.estudioA]);
  const id = await ensaio(app, app.estudioA, app.usuarioA, c.id, "2026-12-14T12:30:00Z");
  const ficha = await (await app.pedir(`/ensaios/${id}`, { cookie: app.cookieA })).text();
  assert.ok(ficha.includes(`href="/ensaios/${id}/mensagem/confirmar"`) && ficha.includes(`href="/ensaios/${id}/mensagem/lembrar"`));
  assert.match(ficha, />Confirmar ensaio<\/a>/);
  assert.match(ficha, />Lembrar<\/a>/);

  // estudio sem endereco configurado: avisa antes de abrir
  const r = await app.pedir(`/ensaios/${id}/mensagem/confirmar`, { cookie: app.cookieA });
  assert.equal(r.status, 200);
  const t = await r.text();
  assert.match(t, /Falta informação nesta mensagem/);
  assert.match(t, /\{local\} \(local do ensaio\)/);
  assert.match(t, /Abrir mesmo assim no WhatsApp/);
  assert.ok(t.includes("Mariana &lt;i&gt;Souza&lt;/i&gt; {hora}") && !t.includes("<i>Souza"), "nome escapado e {hora} literal");
  assert.match(t, /href="https:\/\/wa\.me\/5511900000101\?text=Ol%C3%A1%2C%20Mariana/);
  assert.ok(!/<form[^>]*wa\.me|<script|style=/.test(t));
  assert.match(t, /não envia nada/);

  // com endereco do estudio configurado: sem aviso
  const cfg = { nome: "Estudio Ficticio A", whatsapp: "", endereco: "Rua das Flores, 10", modelo_confirmar: MODELOS_PADRAO.confirmar, modelo_lembrar: MODELOS_PADRAO.lembrar, intervalo_externo: "60", prazo_sinal: "3" };
  assert.equal((await app.pedir("/configuracoes", { metodo: "POST", cookie: app.cookieA, campos: cfg })).status, 303);
  const t2 = await (await app.pedir(`/ensaios/${id}/mensagem/lembrar`, { cookie: app.cookieA })).text();
  assert.ok(!/Falta informação/.test(t2));
  assert.match(t2, />Abrir no WhatsApp</);
  assert.match(t2, /em Rua das Flores, 10\./);

  // protecoes
  assert.equal((await app.pedir(`/ensaios/${id}/mensagem/confirmar`, {})).status, 303);
  assert.equal((await app.pedir(`/ensaios/${id}/mensagem/confirmar`, { metodo: "POST", cookie: app.cookieA })).status, 405);
  assert.equal((await app.pedir(`/ensaios/${id}/mensagem/outro`, { cookie: app.cookieA })).status, 404);
  assert.equal((await app.pedir("/ensaios/nao-e-id/mensagem/confirmar", { cookie: app.cookieA })).status, 404);
});

test("isolamento A x B: B nao abre a mensagem de um ensaio de A", async () => {
  const app = await montarApp();
  const [c] = await app.priv<{ id: string }>("insert into cliente(estudio_id, nome, whatsapp, ficticio) values ($1, 'Cliente Secreta A', '5511900000101', true) returning id", [app.estudioA]);
  const id = await ensaio(app, app.estudioA, app.usuarioA, c.id, "2026-12-14T12:30:00Z");
  for (const tipo of ["confirmar", "lembrar"]) {
    const r = await app.pedir(`/ensaios/${id}/mensagem/${tipo}`, { cookie: app.cookieB });
    assert.equal(r.status, 404);
    const t = await r.text();
    assert.ok(!t.includes("Cliente Secreta A") && !t.includes("wa.me"));
    assert.equal((await app.pedir(`/ensaios/${id}/mensagem/${tipo}`, { cookie: app.cookieA })).status, 200);
  }
});
