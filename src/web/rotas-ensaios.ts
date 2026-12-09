// Telas de ensaio (US-E1-07): agendar (/ensaios/novo), ficha com status e historico (/ensaios/{id}), mudar status.
// Login obrigatorio, POST com checagem de origem, estudio sempre o da sessao. Horarios sempre em America/Sao_Paulo.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import { TIPOS_ENSAIO, formatarTipo, listarClientes, obterCliente } from "../nucleo/clientes.ts";
import {
  CAMPOS_ENSAIO, STATUS_ENSAIO, alterarStatus, criarEnsaio, obterEnsaio, rotuloStatus, validarEnsaio,
  type Avisos, type EntradaEnsaio, type Ensaio, type EnsaioResumo,
} from "../nucleo/ensaios.ts";
import { codigoEnsaio, galeriaDoEnsaio } from "../nucleo/galerias.ts";
import { listarRemarcacoes, remarcarEnsaio, type Remarcacao } from "../nucleo/agenda.ts";
import { instanteSaoPaulo, partesSaoPaulo } from "../nucleo/fuso.ts";
import { formatarWhatsapp } from "../nucleo/validacao.ts";
import { formatarData, formatarDataHora } from "./formatar.ts";
import { html, type HtmlSeguro } from "./html.ts";
import { MSG } from "./mensagens.ts";
import { alerta, campoAreaTexto, campoSelecao, campoTexto, pagina, resumoErros } from "./pagina.ts";
import { exigirSessao, htmlResp, lerFormulario, redirecionar, textoSimples, type SessaoAtiva } from "./rotas-auth.ts";
import { origemConfere } from "./seguranca.ts";

const ICONE: Record<string, string> = { aguardando_sinal: "…", confirmado: "✓", realizado: "✓", cancelado: "✕", faltou: "!" };
const CLASSE: Record<string, string> = { aguardando_sinal: "st-aguardando", confirmado: "st-confirmado", realizado: "st-realizado", cancelado: "st-cancelado", faltou: "st-faltou" };
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export const rotuloLocal = (l: string) => (l === "externo" ? "Externo" : "Estúdio");

export function chipStatus(status: string): HtmlSeguro {
  return html`<span class="chip ${CLASSE[status] ?? ""}"><span aria-hidden="true">${ICONE[status] ?? ""}</span> ${rotuloStatus(status)}</span>`;
}

/** "Segunda, 07/12/2026, 09:00" no horario de Sao Paulo. */
function quando(inicio: Date | string): string {
  const d = new Date(inicio);
  const { data } = partesSaoPaulo(d);
  const dia = DIAS[new Date(`${data}T12:00:00Z`).getUTCDay()];
  return `${dia}, ${formatarDataHora(d).replace(" ", ", ")}`;
}
const hora = (i: Date | string) => partesSaoPaulo(new Date(i)).hora;

export function blocoAvisos(a: Avisos, ajustar = "#hora"): HtmlSeguro {
  const item = (e: EnsaioResumo) => html`<a href="/ensaios/${e.id}">${e.cliente_nome}, ${formatarData(new Date(e.inicio))} ${hora(e.inicio)} (${e.duracao_min} min), ${rotuloLocal(e.local_tipo)}</a>`;
  return html`${a.conflitos.length > 0 ? html`<div class="alert alert-warn" role="alert"><strong>Este horário bate com outro ensaio.</strong>
<ul class="lista-erros">${a.conflitos.map((c) => html`<li>Invade o ensaio de ${item(c)}, das ${hora(c.inicio)} às ${hora(c.fim)}.</li>`)}</ul></div>` : ""}
${a.intervalos.length > 0 ? html`<div class="alert alert-warn" role="alert"><strong>Intervalo curto entre ensaios externos.</strong>
<ul class="lista-erros">${a.intervalos.map((c) => html`<li>Há ${c.folga_min} minutos entre este e o ensaio ${c.posicao === "antes" ? "anterior" : "seguinte"} (${item(c)}); o mínimo configurado é ${a.minimo} minutos.</li>`)}</ul></div>` : ""}
<div class="actions"><a class="btn btn-secondary" href="${ajustar}">Ajustar horário</a><button class="btn btn-danger" type="submit" name="confirmar" value="1">Confirmar mesmo assim</button></div>`;
}

function formulario(s: SessaoAtiva, v: EntradaEnsaio, erros: Record<string, string>, clientes: { id: string; nome: string; whatsapp: string }[], avisos: Avisos | null): string {
  const val = (k: string) => (v[k] ?? "").slice(0, 2000);
  const opcoes = clientes.map((c) => [c.id, `${c.nome} - ${formatarWhatsapp(c.whatsapp)}`] as const);
  const local = val("local") === "externo" ? "externo" : "estudio";
  const origem = clientes.some((c) => c.id === v.cliente) ? v.cliente : null; // tela de origem: ficha da cliente escolhida, senao a Agenda
  const abrirNova = val("n_nome") !== "" || val("n_zap") !== "" || erros.n_nome || erros.n_zap;
  return pagina({
    titulo: "Agendar ensaio",
    estudio: s.estudioNome,
    ativo: "agenda",
    voltar: origem ? { rotulo: "Ficha da cliente", href: `/clientes/${origem}` } : { rotulo: "Agenda", href: "/agenda" },
    conteudo: html`<h1>Agendar ensaio</h1>
${resumoErros(CAMPOS_ENSAIO.filter((c) => erros[c]).map((c) => ({ campo: c, texto: erros[c] })))}
<form method="post" action="/ensaios/novo" novalidate>
${avisos ? blocoAvisos(avisos) : ""}
<section class="card"><h2>Cliente</h2>
${campoSelecao({ id: "cliente", nome: "cliente", rotulo: "Cliente", opcoes, valor: val("cliente"), vazio: "Escolha uma cliente", erro: erros.cliente })}
<details${abrirNova ? html` open` : ""}><summary>Ou cadastrar uma nova cliente sem sair daqui</summary>
<div class="mais-info">
${campoTexto({ id: "n_nome", nome: "n_nome", rotulo: "Nome", valor: val("n_nome"), erro: erros.n_nome, autocompletar: "off" })}
${campoTexto({ id: "n_zap", nome: "n_zap", rotulo: "WhatsApp com DDD", tipo: "tel", valor: val("n_zap"), erro: erros.n_zap, dica: "Exemplo: (11) 90000-0101", autocompletar: "off" })}
</div></details></section>
<section class="card"><h2>Quando e onde</h2>
${campoSelecao({ id: "tipo", nome: "tipo", rotulo: "Tipo de ensaio", opcoes: TIPOS_ENSAIO, valor: val("tipo"), vazio: "Escolha o tipo", erro: erros.tipo })}
<div class="grid-3">
${campoTexto({ id: "data", nome: "data", rotulo: "Data", tipo: "date", valor: val("data"), obrigatorio: true, erro: erros.data, autocompletar: "off" })}
${campoTexto({ id: "hora", nome: "hora", rotulo: "Hora de início", tipo: "time", valor: val("hora"), obrigatorio: true, erro: erros.hora, autocompletar: "off" })}
${campoTexto({ id: "duracao", nome: "duracao", rotulo: "Duração (minutos)", tipo: "number", valor: val("duracao") || "60", erro: erros.duracao, autocompletar: "off" })}
</div>
<fieldset><legend>Local</legend>
<div class="choice"><input id="l1" type="radio" name="local" value="estudio"${local === "estudio" ? html` checked` : ""}><label for="l1">Estúdio</label></div>
<div class="choice"><input id="l2" type="radio" name="local" value="externo"${local === "externo" ? html` checked` : ""}><label for="l2">Externo (informe o endereço abaixo)</label></div>
</fieldset>
${campoTexto({ id: "endereco", nome: "endereco", rotulo: "Endereço (obrigatório se Externo)", valor: val("endereco"), erro: erros.endereco, autocompletar: "off" })}
${campoAreaTexto({ id: "obs", nome: "obs", rotulo: "Observações", valor: val("obs"), erro: erros.obs })}
<p class="muted small">Status inicial: Aguardando sinal. Você muda depois na ficha do ensaio.</p>
<div class="actions"><button class="btn" type="submit">Salvar ensaio</button><a class="btn btn-secondary" href="/clientes">Cancelar</a></div>
</section>
</form>`,
  });
}

interface ExtrasFicha { galeria?: { id: string; estado: string } | null; reativar?: { status: string; avisos: Avisos } | null; remarcacoes?: Remarcacao[]; remarcar?: { data: string; hora: string; avisos: Avisos | null; erro: string | null } }

function fichaEnsaio(s: SessaoAtiva, e: Ensaio, salvo: boolean, x: ExtrasFicha = {}): string {
  const reativar = x.reativar ?? null;
  const atual = partesSaoPaulo(new Date(e.inicio));
  const rm = x.remarcar ?? { data: atual.data, hora: atual.hora, avisos: null, erro: null };
  const remarcacoes = x.remarcacoes ?? [];
  const linha = (rot: string, v: string | null) => html`<dt>${rot}</dt><dd>${v && v !== "" ? v : "Sem registro."}</dd>`;
  return pagina({
    titulo: `Ensaio de ${e.cliente_nome}`,
    estudio: s.estudioNome,
    ativo: "agenda",
    voltar: { rotulo: "Agenda", href: "/agenda" },
    conteudo: html`<h1>Ensaio de ${e.cliente_nome}</h1>
${salvo ? alerta("ok", MSG.salvoComSucesso) : ""}
<p>${chipStatus(e.status)} <span class="where">${rotuloLocal(e.local_tipo)}</span></p>
<div class="actions"><a class="btn btn-secondary" href="/ensaios/${e.id}/mensagem/confirmar">Confirmar ensaio</a><a class="btn btn-secondary" href="/ensaios/${e.id}/mensagem/lembrar">Lembrar</a></div>
<div class="grid-2">
<section class="card" aria-labelledby="h-det"><h2 id="h-det">Detalhes</h2>
<dl class="kv"><dt>Cliente</dt><dd><a href="/clientes/${e.cliente_id}">${e.cliente_nome}</a> · ${formatarWhatsapp(e.cliente_whatsapp)}</dd>
${linha("Tipo", formatarTipo(e.tipo))}${linha("Data e hora", `${quando(e.inicio)} (${e.duracao_min} min)`)}${linha("Local", e.local_tipo === "externo" ? `Externo · ${e.endereco ?? ""}` : "Estúdio")}${linha("Observações", e.observacoes)}</dl></section>
<section class="card" aria-labelledby="h-st"><h2 id="h-st">Status</h2>
<form method="post" action="/ensaios/${e.id}/status">
${reativar ? html`<p><strong>Reativar como ${rotuloStatus(reativar.status)}:</strong> o horário deste ensaio está ocupado ou muito próximo de outro.</p>${blocoAvisos(reativar.avisos, `/ensaios/${e.id}`)}` : ""}
${campoSelecao({ id: "status", nome: "status", rotulo: "Mudar status para", opcoes: STATUS_ENSAIO, valor: reativar ? reativar.status : e.status })}
<button class="btn" type="submit">Salvar status</button></form>
<h3>Histórico de status</h3>
<ul class="hist">${e.historico.map((h, i) => html`<li><strong>${formatarDataHora(h.criado_em)}</strong> · ${rotuloStatus(h.status)}${i === e.historico.length - 1 ? " (criado)" : ""}<br><span class="muted small">registrado por ${h.quem}</span></li>`)}</ul></section>
</div>
<section class="card" aria-labelledby="h-gal"><h2 id="h-gal">Galeria</h2>
<p class="muted">Código do ensaio: <strong>#${codigoEnsaio(e.id)}</strong> (aparece na marca d'água por padrão).</p>
${x.galeria ? html`<p><a class="btn btn-secondary" href="/galerias/${x.galeria.id}">Abrir a galeria deste ensaio</a></p>` : html`<p><a class="btn btn-secondary" href="/galerias/nova?ensaio=${e.id}">Criar galeria</a></p>`}</section>
<section class="card" aria-labelledby="h-rm"><h2 id="h-rm">Remarcar</h2>
<form method="post" action="/ensaios/${e.id}/remarcar" novalidate>
${rm.erro ? alerta("error", rm.erro) : ""}
${rm.avisos ? blocoAvisos(rm.avisos, `/ensaios/${e.id}`) : ""}
<div class="grid-3">
${campoTexto({ id: "rdata", nome: "data", rotulo: "Nova data", tipo: "date", valor: rm.data, obrigatorio: true, autocompletar: "off" })}
${campoTexto({ id: "rhora", nome: "hora", rotulo: "Nova hora de início", tipo: "time", valor: rm.hora, obrigatorio: true, autocompletar: "off" })}
</div>
<p class="muted small">A duração (${e.duracao_min} min) é mantida. Conflitos e intervalos curtos entre ensaios externos são avisados como no agendamento.</p>
<button class="btn" type="submit">Remarcar ensaio</button></form>
${remarcacoes.length > 0 ? html`<h3>Remarcações</h3><ul class="hist">${remarcacoes.map((r) => html`<li>Remarcado de ${formatarDataHora(r.de_inicio)} para ${formatarDataHora(r.para_inicio)}<br><span class="muted small">em ${formatarDataHora(r.criado_em)}, por ${r.quem}</span></li>`)}</ul>` : ""}</section>`,
  });
}

export async function rotaEnsaios(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const m = casar("ensaios", url.pathname);
  if (!m) return null;
  const banco = config.banco;
  if (!banco) return null;
  const post = request.method === "POST";
  if (request.method !== "GET" && request.method !== "HEAD" && !post) return textoSimples(405, "Metodo nao permitido.");
  if (post && !origemConfere(request, config.porta)) return textoSimples(403, "Origem nao permitida.");
  const g = await exigirSessao(request, config);
  if ("resposta" in g) return g.resposta;
  const s = g.sessao; // o estudio vem SEMPRE da sessao; nenhum campo do formulario o define
  const [, alvo, sufixo] = m;
  const naoEncontrado = () => htmlResp(pagina({ titulo: "Não encontrado", estudio: s.estudioNome, ativo: "agenda", conteudo: html`<h1>${MSG.naoEncontrado}</h1><p><a href="/clientes">Voltar</a></p>` }), 404);

  if (alvo === "novo") {
    if (sufixo) return naoEncontrado();
    const clientes = await listarClientes(banco, s.estudioId, "");
    if (!post) {
      const pre = url.searchParams.get("cliente") ?? "";
      const c = pre !== "" ? await obterCliente(banco, s.estudioId, pre) : null;
      return htmlResp(formulario(s, c ? { cliente: c.id, tipo: c.tipo_ensaio ?? "", local: "estudio", duracao: "60" } : { local: "estudio", duracao: "60" }, {}, clientes, null));
    }
    const f = await lerFormulario(request);
    if (!f) return textoSimples(400, "Requisicao invalida.");
    const e: EntradaEnsaio = {};
    for (const c of CAMPOS_ENSAIO) e[c] = f.get(c) ?? ""; // so os campos conhecidos; estudio_id enviado e ignorado
    const v = validarEnsaio(e);
    if (!v.ok) return htmlResp(formulario(s, e, v.erros, clientes, null), 400);
    const r = await criarEnsaio(banco, s.estudioId, s.usuarioId, v.valor, e.confirmar === "1");
    if (r.tipo === "cliente_inexistente") return htmlResp(formulario(s, e, { cliente: "Cliente: escolha uma cliente da lista." }, clientes, null), 400);
    if (r.tipo === "avisos") return htmlResp(formulario(s, e, {}, clientes, r.avisos));
    return redirecionar(`/ensaios/${r.id}?salvo=1`);
  }

  const ensaio = await obterEnsaio(banco, s.estudioId, alvo);
  if (!ensaio) return naoEncontrado(); // inexistente OU de outro estudio: mesma resposta
  const gal = await galeriaDoEnsaio(banco, s.estudioId, ensaio.id);
  const fichaCom = (salvo: boolean, x: ExtrasFicha = {}) => fichaEnsaio(s, ensaio, salvo, { galeria: gal, ...x });
  if (!sufixo) {
    if (post) return textoSimples(405, "Metodo nao permitido.");
    return htmlResp(fichaCom(url.searchParams.get("salvo") === "1", { remarcacoes: await listarRemarcacoes(banco, s.estudioId, ensaio.id) }));
  }
  if (!post) return textoSimples(405, "Metodo nao permitido.");
  const f = await lerFormulario(request);
  if (!f) return textoSimples(400, "Requisicao invalida.");
  if (sufixo === "/remarcar") {
    const data = (f.get("data") ?? "").trim();
    const horaTxt = (f.get("hora") ?? "").trim();
    const novoInicio = instanteSaoPaulo(data, horaTxt);
    const ano = Number(data.slice(0, 4));
    const remarcacoes = await listarRemarcacoes(banco, s.estudioId, ensaio.id);
    if (!novoInicio || ano < 2020 || ano > 2100) return htmlResp(fichaCom(false, { remarcacoes, remarcar: { data, hora: horaTxt, avisos: null, erro: "Nova data e hora: informe uma data e uma hora válidas, como 14/12/2026 e 09:30." } }), 400);
    const r = await remarcarEnsaio(banco, s.estudioId, s.usuarioId, ensaio.id, novoInicio, f.get("confirmar") === "1");
    if (r.tipo === "nao_encontrado") return naoEncontrado();
    if (r.tipo === "avisos") return htmlResp(fichaCom(false, { remarcacoes, remarcar: { data, hora: horaTxt, avisos: r.avisos, erro: null } }));
    return redirecionar(`/ensaios/${ensaio.id}?salvo=1`);
  }
  const novo = f.get("status") ?? "";
  if (!STATUS_ENSAIO.some(([k]) => k === novo)) return textoSimples(400, "Status invalido.");
  const r = await alterarStatus(banco, s.estudioId, s.usuarioId, ensaio.id, novo, f.get("confirmar") === "1");
  if (r === false) return naoEncontrado();
  if (typeof r === "object") return htmlResp(fichaCom(false, { reativar: { status: novo, avisos: r.avisos }, remarcacoes: await listarRemarcacoes(banco, s.estudioId, ensaio.id) }));
  return redirecionar(`/ensaios/${ensaio.id}?salvo=1`);
}
