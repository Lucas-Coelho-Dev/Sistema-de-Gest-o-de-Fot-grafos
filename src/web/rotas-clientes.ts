// Telas de cliente (US-E1-04): lista com busca simples, cadastro, ficha e edicao. Dados de saude (US-E1-05) so aparecem na ficha.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import { LIMITE_LISTA, MAX_FILHOS, TIPOS_ENSAIO, arquivarCliente, criarCliente, editarCliente, listarClientes, listarEnsaiosDaCliente, obterCliente, validarCliente, type Cliente, type EnsaioDaCliente, type EntradaCliente } from "../nucleo/clientes.ts";
import { lerConsentimentos, type EstadoConsentimento } from "../nucleo/consentimentos.ts";
import { obterSaude, type DadosSaude } from "../nucleo/saude.ts";
import { formatarWhatsapp } from "../nucleo/validacao.ts";
import { formatarDataHora } from "./formatar.ts";
import { html, type HtmlSeguro } from "./html.ts";
import { MSG } from "./mensagens.ts";
import { chipStatus, rotuloLocal } from "./rotas-ensaios.ts";
import { alerta, campoAreaTexto, campoSelecao, campoTexto, pagina, resumoErros } from "./pagina.ts";
import { exigirSessao, htmlResp, lerFormulario, redirecionar, textoSimples, type SessaoAtiva } from "./rotas-auth.ts";
import { origemConfere } from "./seguranca.ts";

const CAMPOS = ["nome", "whatsapp", "email", "tipo", "conheceu", "responsaveis", "obs",
  ...Array.from({ length: MAX_FILHOS }, (_, i) => [`filho_nome_${i + 1}`, `filho_nasc_${i + 1}`]).flat()] as const;
const rotuloTipo = (v: string | null) => TIPOS_ENSAIO.find(([k]) => k === v)?.[1] ?? "";
const dataBr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

function paraEntrada(c: Cliente): EntradaCliente {
  const e: EntradaCliente = {
    nome: c.nome, whatsapp: formatarWhatsapp(c.whatsapp), email: c.email ?? "", tipo: c.tipo_ensaio ?? "", conheceu: c.como_conheceu ?? "",
    responsaveis: c.responsaveis ?? "", obs: c.observacoes ?? "",
  };
  c.filhos.forEach((f, i) => { e[`filho_nome_${i + 1}`] = f.nome; e[`filho_nasc_${i + 1}`] = f.nascimento ?? ""; });
  return e;
}

function formulario(s: SessaoAtiva, titulo: string, acao: string, v: EntradaCliente, erros: Record<string, string>, voltar: string): string {
  const val = (k: string) => (v[k] ?? "").slice(0, 2000);
  const filhos = Array.from({ length: MAX_FILHOS }, (_, i) => i + 1).map((n) => html`<fieldset><legend>Filho ou filha ${n}</legend>
${campoTexto({ id: `filho_nome_${n}`, nome: `filho_nome_${n}`, rotulo: "Nome", valor: val(`filho_nome_${n}`), erro: erros[`filho_nome_${n}`], autocompletar: "off" })}
${campoTexto({ id: `filho_nasc_${n}`, nome: `filho_nasc_${n}`, rotulo: "Data de nascimento", tipo: "date", valor: val(`filho_nasc_${n}`), erro: erros[`filho_nasc_${n}`], autocompletar: "off" })}
</fieldset>`);
  const temOpcional = ["email", "conheceu", "responsaveis", "obs", ...CAMPOS.filter((c) => c.startsWith("filho_"))].some((c) => val(c) !== "" || erros[c]);
  return pagina({
    titulo,
    estudio: s.estudioNome,
    ativo: "clientes",
    voltar: { rotulo: voltar === "/clientes" ? "Clientes" : "Ficha da cliente", href: voltar },
    conteudo: html`<h1>${titulo}</h1>
<p class="muted">Só nome e WhatsApp são obrigatórios. O resto pode ser preenchido depois.</p>
${resumoErros(CAMPOS.filter((c) => erros[c]).map((c) => ({ campo: c, texto: erros[c] })))}
<form method="post" action="${acao}" novalidate>
<section class="card"><h2>O essencial</h2>
${campoTexto({ id: "nome", nome: "nome", rotulo: "Nome", valor: val("nome"), obrigatorio: true, erro: erros.nome, autocompletar: "off" })}
${campoTexto({ id: "whatsapp", nome: "whatsapp", rotulo: "WhatsApp com DDD", tipo: "tel", valor: val("whatsapp"), obrigatorio: true, erro: erros.whatsapp, dica: "Exemplo: (11) 90000-0101", autocompletar: "off" })}
${campoSelecao({ id: "tipo", nome: "tipo", rotulo: "Tipo de ensaio", opcoes: TIPOS_ENSAIO, valor: val("tipo"), vazio: "Escolher depois", erro: erros.tipo })}
<div class="actions"><button class="btn" type="submit">Salvar cliente</button><a class="btn btn-secondary" href="${voltar}">Cancelar</a></div>
</section>
<section class="card" aria-label="Campos opcionais"><details${temOpcional ? html` open` : ""}><summary>Mais informações (opcional)</summary>
<div class="mais-info">
${campoTexto({ id: "email", nome: "email", rotulo: "E-mail", tipo: "email", valor: val("email"), erro: erros.email, autocompletar: "off" })}
${campoTexto({ id: "conheceu", nome: "conheceu", rotulo: "Como conheceu o estúdio", valor: val("conheceu"), erro: erros.conheceu, autocompletar: "off" })}
${campoTexto({ id: "responsaveis", nome: "responsaveis", rotulo: "Responsáveis (nomes)", valor: val("responsaveis"), erro: erros.responsaveis, autocompletar: "off" })}
${filhos}
${campoAreaTexto({ id: "obs", nome: "obs", rotulo: "Observações", valor: val("obs"), erro: erros.obs })}
<p class="note">Dados de saúde (semanas de gestação, data prevista do parto) ficam na seção sensível da ficha, com consentimento. Não são pedidos aqui.</p>
</div></details></section>
</form>`,
  });
}

function ficha(s: SessaoAtiva, c: Cliente, salvo: boolean, saude: DadosSaude, cons: EstadoConsentimento, ensaios: EnsaioDaCliente[]): string {
  const linha = (rot: string, v: string | null) => html`<dt>${rot}</dt><dd>${v && v !== "" ? v : "Sem registro."}</dd>`;
  const chip = (b: boolean) => b
    ? html`<span class="chip st-confirmado"><span aria-hidden="true">✓</span> Autorizado</span>`
    : html`<span class="chip st-cancelado"><span aria-hidden="true">✕</span> Não autorizado</span>`;
  const quando = cons.ultimo ? html`<span class="muted small">em ${formatarDataHora(cons.ultimo.criado_em)} · termo v${cons.ultimo.termo_versao}</span>` : html`<span class="muted small">padrão até a fotógrafa marcar</span>`;
  return pagina({
    titulo: c.nome,
    estudio: s.estudioNome,
    ativo: "clientes",
    voltar: c.arquivado_em ? { rotulo: "Clientes arquivadas", href: "/clientes?arquivada=1" } : { rotulo: "Clientes", href: "/clientes" },
    conteudo: html`<h1>${c.nome}</h1>
${salvo ? alerta("ok", MSG.salvoComSucesso) : ""}
${c.arquivado_em ? alerta("warn", "Esta cliente está arquivada.", " Ela não aparece na lista de clientes, mas nada foi apagado.") : ""}
<div class="actions">${c.arquivado_em ? "" : html`<a class="btn" href="/ensaios/novo?cliente=${c.id}">Agendar ensaio</a>`}<a class="btn btn-secondary" href="/clientes/${c.id}/editar">Editar</a>${c.arquivado_em ? "" : html`<a class="btn btn-danger" href="/clientes/${c.id}/arquivar">Arquivar cliente</a>`}<a class="btn btn-secondary" href="/clientes">Voltar à lista</a></div>
<section class="card" aria-labelledby="h-contato"><h2 id="h-contato">Contato e dados gerais</h2>
<dl class="kv">${linha("WhatsApp", formatarWhatsapp(c.whatsapp))}${linha("E-mail", c.email)}${linha("Tipo de ensaio", rotuloTipo(c.tipo_ensaio))}${linha("Como conheceu", c.como_conheceu)}${linha("Responsáveis", c.responsaveis)}${linha("Observações", c.observacoes)}</dl></section>
<section class="card" aria-labelledby="h-sens"><h2 id="h-sens">Dados sensíveis <span class="sens">Dado sensível</span></h2>
<p class="muted small">Visíveis só nesta ficha. Opcionais e protegidos pela LGPD.</p>
<dl class="kv">${linha("Semanas de gestação", saude.semanas_gestacao === null ? null : `${saude.semanas_gestacao} semanas`)}${linha("Data prevista do parto", dataBr(saude.data_prevista_parto))}${linha("Observações de saúde", saude.observacoes_saude)}</dl>
<a class="btn btn-secondary" href="/clientes/${c.id}/saude">Editar dados de saúde</a></section>
<section class="card" aria-labelledby="h-cons"><h2 id="h-cons">Consentimentos</h2>
<ul class="list">
<li class="row"><span><strong>Realizar o ensaio e entregar as fotos</strong><br>${chip(cons.ensaio)} ${quando}</span></li>
<li class="row"><span><strong>Usar imagens em portfólio e redes sociais</strong><br>${chip(cons.imagem)} ${quando}</span></li></ul>
<a class="btn btn-secondary" href="/clientes/${c.id}/consentimentos">Ver e alterar consentimentos</a></section>
<section class="card" aria-labelledby="h-ens"><h2 id="h-ens">Ensaios</h2>
${ensaios.length === 0 ? html`<p class="muted">Sem registro.</p>` : html`<ul class="list">${ensaios.map((e) => html`<li><a class="row" href="/ensaios/${e.id}"><span><strong>${formatarDataHora(e.inicio)}</strong> <span class="muted">· ${rotuloTipo(e.tipo)} · ${rotuloLocal(e.local_tipo)}</span></span><span>${chipStatus(e.status)}</span></a></li>`)}</ul>`}</section>
<section class="card" aria-labelledby="h-filhos"><h2 id="h-filhos">Filhos</h2>
${c.filhos.length === 0 ? html`<p class="muted">Sem registro.</p>` : html`<ul class="list">${c.filhos.map((f) => html`<li class="row"><span><strong>${f.nome}</strong>${f.nascimento ? html` <span class="muted">· nasceu em ${dataBr(f.nascimento)}</span>` : ""}</span></li>`)}</ul>`}</section>`,
  });
}

function lista(s: SessaoAtiva, itens: { id: string; nome: string; whatsapp: string; tipo_ensaio: string | null }[], q: string, tipo: string, arquivada = false): string {
  const filtrando = q !== "" || tipo !== "";
  const corpo: HtmlSeguro = itens.length === 0
    ? html`<p class="muted">${filtrando ? MSG.semResultados : "Você ainda não cadastrou nenhuma cliente."}</p>`
    : html`<ul class="list">${itens.map((c) => html`<li><a class="row row-client" href="/clientes/${c.id}"><span><strong>${c.nome}</strong><br><span class="muted">${formatarWhatsapp(c.whatsapp)}</span></span><span>${rotuloTipo(c.tipo_ensaio)}</span><span class="muted" aria-hidden="true">Abrir ›</span></a></li>`)}</ul>`;
  return pagina({
    titulo: "Clientes",
    estudio: s.estudioNome,
    ativo: "clientes",
    conteudo: html`<h1>Clientes</h1>
${arquivada ? alerta("ok", "Cliente arquivada.", " Ela saiu da lista; nada foi apagado.") : ""}
<div class="actions"><a class="btn" href="/clientes/novo">Nova cliente</a></div>
<form class="card" role="search" aria-label="Buscar clientes" action="/clientes" method="get">
${campoTexto({ id: "busca", nome: "q", rotulo: "Buscar por nome ou parte do WhatsApp", tipo: "search", valor: q, autocompletar: "off" })}
${campoSelecao({ id: "tipo", nome: "tipo", rotulo: "Tipo de ensaio", opcoes: TIPOS_ENSAIO, valor: tipo, vazio: "Todos os tipos" })}
<div class="field"><label for="agenda-especial">Agenda especial</label><select id="agenda-especial" name="agenda" disabled aria-describedby="agenda-especial-dica"><option>Todas</option></select><span class="hint" id="agenda-especial-dica">${MSG.emBreve}</span></div>
<div class="actions"><button class="btn" type="submit">Buscar</button><a class="btn btn-secondary" href="/clientes">Limpar</a></div></form>
<section class="card" aria-labelledby="h-lista"><h2 id="h-lista">${itens.length === 1 ? "1 cliente" : `${itens.length} clientes`}</h2>${itens.length >= LIMITE_LISTA ? html`<p class="muted small">Mostrando as primeiras ${LIMITE_LISTA}. Refine a busca para ver as demais.</p>` : ""}${corpo}</section>`,
  });
}

function confirmarArquivar(s: SessaoAtiva, c: Cliente): string {
  return pagina({
    titulo: "Arquivar cliente",
    estudio: s.estudioNome,
    ativo: "clientes",
    voltar: { rotulo: "Ficha da cliente", href: `/clientes/${c.id}` },
    conteudo: html`<h1>Arquivar ${c.nome}?</h1>
${c.arquivado_em ? alerta("info", "Esta cliente já está arquivada.") : ""}
<section class="card"><p>A cliente deixa de aparecer na lista e não poderá receber novos ensaios. <strong>Nada é apagado</strong>: a ficha, os ensaios e o histórico continuam guardados.</p>
<form method="post" action="/clientes/${c.id}/arquivar"><div class="actions">${c.arquivado_em ? "" : html`<button class="btn btn-danger" type="submit">Sim, arquivar</button>`}<a class="btn btn-secondary" href="/clientes/${c.id}">Não, voltar</a></div></form></section>`,
  });
}

export async function rotaClientes(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const m = casar("clientes", url.pathname);
  if (!m) return null;
  const banco = config.banco;
  if (!banco) return null;
  const post = request.method === "POST";
  if (request.method !== "GET" && request.method !== "HEAD" && !post) return textoSimples(405, "Metodo nao permitido.");
  if (post && !origemConfere(request, config.porta)) return textoSimples(403, "Origem nao permitida.");
  const g = await exigirSessao(request, config);
  if ("resposta" in g) return g.resposta;
  const s = g.sessao; // o estudio vem SEMPRE da sessao; nenhum campo do formulario o define
  const alvo = m[1];
  const editar = m[2] === "/editar";
  const arquivar = m[2] === "/arquivar";
  const naoEncontrado = () => htmlResp(pagina({ titulo: "Não encontrado", estudio: s.estudioNome, ativo: "clientes", conteudo: html`<h1>${MSG.naoEncontrado}</h1><p><a href="/clientes">Voltar à lista</a></p>` }), 404);

  if (alvo === undefined) { // /clientes
    if (post) return textoSimples(405, "Metodo nao permitido.");
    const q = (url.searchParams.get("q") ?? "").slice(0, 100);
    const tipoParam = url.searchParams.get("tipo") ?? "";
    const tipo = TIPOS_ENSAIO.some(([v]) => v === tipoParam) ? tipoParam : "";
    return htmlResp(lista(s, await listarClientes(banco, s.estudioId, q, tipo), q, tipo, url.searchParams.get("arquivada") === "1"));
  }

  const lerEntrada = async (): Promise<EntradaCliente | null> => {
    const f = await lerFormulario(request);
    if (!f) return null;
    const e: EntradaCliente = {};
    for (const c of CAMPOS) e[c] = f.get(c) ?? ""; // so os campos conhecidos; estudio_id enviado e ignorado
    return e;
  };

  if (alvo === "novo") {
    if (!post) return htmlResp(formulario(s, "Nova cliente", "/clientes/novo", {}, {}, "/clientes"));
    const e = await lerEntrada();
    if (!e) return textoSimples(400, "Requisicao invalida.");
    const v = validarCliente(e);
    if (!v.ok) return htmlResp(formulario(s, "Nova cliente", "/clientes/novo", e, v.erros, "/clientes"), 400);
    const id = await criarCliente(banco, s.estudioId, s.usuarioId, v.valor);
    return redirecionar(`/clientes/${id}?salvo=1`);
  }

  const c = await obterCliente(banco, s.estudioId, alvo);
  if (!c) return naoEncontrado(); // inexistente OU de outro estudio: mesma resposta
  if (arquivar) {
    if (!post) return htmlResp(confirmarArquivar(s, c));
    if (!(await arquivarCliente(banco, s.estudioId, s.usuarioId, c.id))) return htmlResp(confirmarArquivar(s, c)); // ja arquivada: nada a fazer
    return redirecionar("/clientes?arquivada=1");
  }
  if (!editar) {
    if (post) return textoSimples(405, "Metodo nao permitido.");
    const saude = await obterSaude(banco, s.estudioId, c.id);
    const cons = await lerConsentimentos(banco, s.estudioId, c.id);
    if (!cons) return naoEncontrado();
    return htmlResp(ficha(s, c, url.searchParams.get("salvo") === "1", saude, cons, await listarEnsaiosDaCliente(banco, s.estudioId, c.id)));
  }
  const acao = `/clientes/${c.id}/editar`;
  if (!post) return htmlResp(formulario(s, "Editar cliente", acao, paraEntrada(c), {}, `/clientes/${c.id}`));
  const e = await lerEntrada();
  if (!e) return textoSimples(400, "Requisicao invalida.");
  const v = validarCliente(e);
  if (!v.ok) return htmlResp(formulario(s, "Editar cliente", acao, e, v.erros, `/clientes/${c.id}`), 400);
  if (!(await editarCliente(banco, s.estudioId, s.usuarioId, c.id, v.valor))) return naoEncontrado();
  return redirecionar(`/clientes/${c.id}?salvo=1`);
}
