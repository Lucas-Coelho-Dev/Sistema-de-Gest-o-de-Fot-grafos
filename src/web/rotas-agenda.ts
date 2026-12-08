// Agenda (US-E1-08): /agenda?visao=dia|semana|mes&data=aaaa-mm-dd. Dia e a visao padrao (celular).
// Login obrigatorio, somente leitura (GET), estudio sempre o da sessao. Horarios em America/Sao_Paulo.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import {
  VISOES, diaDaSemana, diaDoInstante, diaValido, diasDoMes, inicioSemana, listarEnsaiosPeriodo, periodoDaVisao, primeiroDoMes, somarDias, somarMeses,
  type EnsaioAgenda, type Visao,
} from "../nucleo/agenda.ts";
import { formatarTipo } from "../nucleo/clientes.ts";
import { partesSaoPaulo } from "../nucleo/fuso.ts";
import { html, type HtmlSeguro } from "./html.ts";
import { pagina } from "./pagina.ts";
import { chipStatus, rotuloLocal } from "./rotas-ensaios.ts";
import { exigirSessao, htmlResp, textoSimples } from "./rotas-auth.ts";

const DIAS_LONGOS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const DIAS_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const br = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const brCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const hora = (i: Date | string) => partesSaoPaulo(new Date(i)).hora;
const link = (visao: Visao, dia: string) => `/agenda?visao=${visao}&data=${dia}`;
const ehExterno = (e: EnsaioAgenda) => e.local_tipo === "externo";
const nomeCurto = (n: string) => { const p = n.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0]; };

function navegacao(visao: Visao, dia: string, hoje: string): HtmlSeguro {
  const aba = (v: Visao, rotulo: string) => html`<li><a href="${link(v, dia)}"${v === visao ? html` aria-current="page"` : ""}>${rotulo}</a></li>`;
  return html`<nav aria-label="Visão da agenda"><ul class="seg">${aba("dia", "Dia")}${aba("semana", "Semana")}${aba("mes", "Mês")}</ul></nav>
<p class="actions-topo"><a class="btn btn-secondary" href="${link(visao, hoje)}">Hoje</a></p>`;
}

function barraData(visao: Visao, dia: string, titulo: HtmlSeguro | string, anterior: string, proximo: string, rotAnt: string, rotProx: string): HtmlSeguro {
  return html`<div class="datebar"><a class="btn btn-secondary" href="${link(visao, anterior)}" aria-label="${rotAnt}">‹</a><h2>${titulo}</h2><a class="btn btn-secondary" href="${link(visao, proximo)}" aria-label="${rotProx}">›</a></div>`;
}

function etiquetaLocal(e: EnsaioAgenda): HtmlSeguro {
  return html`<span class="where${ehExterno(e) ? " where-ext" : ""}">${rotuloLocal(e.local_tipo)}</span>`;
}

function visaoDia(ensaios: EnsaioAgenda[], dia: string, hoje: string): HtmlSeguro {
  const titulo = html`${DIAS_LONGOS[diaDaSemana(dia)]}, ${br(dia)}${dia === hoje ? html` <span class="chip st-realizado">Hoje</span>` : ""}`;
  const corpo = ensaios.length === 0
    ? html`<p class="muted">Sem ensaios neste dia.</p>`
    : html`<div class="card">${ensaios.map((e) => html`<div class="slot"><time datetime="${hora(e.inicio)}">${hora(e.inicio)}</time>
<a class="ev${ehExterno(e) ? " ev-ext" : ""}" href="/ensaios/${e.id}"><strong>${e.cliente_nome}</strong> · ${formatarTipo(e.tipo)} · ${e.duracao_min} min
<span class="meta">${etiquetaLocal(e)}${chipStatus(e.status)}</span>${ehExterno(e) && e.endereco ? html`<span class="small muted">${e.endereco}</span>` : ""}</a></div>`)}</div>`;
  return html`${barraData("dia", dia, titulo, somarDias(dia, -1), somarDias(dia, 1), "Dia anterior", "Próximo dia")}${corpo}
<p class="note">Legenda: contorno contínuo = Estúdio; contorno tracejado = Externo (além da palavra, nunca só cor).</p>`;
}

function visaoSemana(ensaios: EnsaioAgenda[], dia: string, hoje: string): HtmlSeguro {
  const ini = inicioSemana(dia);
  const dias = Array.from({ length: 7 }, (_, i) => somarDias(ini, i));
  const colunas = dias.map((d, i) => {
    const doDia = ensaios.filter((e) => diaDoInstante(e.inicio) === d);
    return html`<section${d === hoje ? html` class="today"` : ""} aria-labelledby="d${i}"><h3 id="d${i}"><a href="${link("dia", d)}">${DIAS_CURTOS[diaDaSemana(d)]} ${brCurto(d)}${d === hoje ? " (hoje)" : ""}</a></h3>
${doDia.length === 0 ? html`<p class="muted small">Sem ensaios.</p>` : doDia.map((e) => html`<a class="mini${ehExterno(e) ? " mini-ext" : ""}" href="/ensaios/${e.id}"><b>${hora(e.inicio)} ${nomeCurto(e.cliente_nome)}</b>${formatarTipo(e.tipo)} · ${etiquetaLocal(e)} ${chipStatus(e.status)}</a>`)}</section>`;
  });
  const fim = dias[6];
  return html`${barraData("semana", dia, `${brCurto(ini)} a ${br(fim)}`, somarDias(ini, -7), somarDias(ini, 7), "Semana anterior", "Próxima semana")}
<div class="week">${colunas}</div>
<p class="note">Contorno tracejado e a palavra Externo marcam ensaios externos. No celular os dias ficam empilhados; no computador, em 7 colunas.</p>`;
}

function visaoMes(ensaios: EnsaioAgenda[], dia: string, hoje: string): HtmlSeguro {
  const primeiro = primeiroDoMes(dia);
  const ini = inicioSemana(primeiro);
  const total = diasDoMes(dia);
  const semanas = Math.ceil(((diaDaSemana(primeiro) + 6) % 7 + total) / 7);
  const linhas: HtmlSeguro[] = [];
  for (let s = 0; s < semanas; s++) {
    const celulas: HtmlSeguro[] = [];
    for (let c = 0; c < 7; c++) {
      const d = somarDias(ini, s * 7 + c);
      if (d.slice(0, 7) !== primeiro.slice(0, 7)) { celulas.push(html`<td class="out"><span class="day">${Number(d.slice(8, 10))}</span></td>`); continue; }
      const doDia = ensaios.filter((e) => diaDoInstante(e.inicio) === d);
      const n = doDia.length;
      const rotulo = `Dia ${Number(d.slice(8, 10))}${d === hoje ? ", hoje" : ""}, ${n === 0 ? "sem ensaios" : n === 1 ? "1 ensaio" : `${n} ensaios`}`;
      celulas.push(html`<td${d === hoje ? html` class="today"` : ""}><a class="day" href="${link("dia", d)}" aria-label="${rotulo}"><span>${Number(d.slice(8, 10))}</span>${n > 0 ? html`<span class="count">${n}</span>` : ""}</a>
${n > 0 ? html`<ul class="pills">${doDia.slice(0, 3).map((e) => html`<li${ehExterno(e) ? html` class="ext"` : ""}>${hora(e.inicio)} ${nomeCurto(e.cliente_nome)}${ehExterno(e) ? " (Ext.)" : ""}</li>`)}${n > 3 ? html`<li>+${n - 3} ensaios</li>` : ""}</ul>` : ""}</td>`);
    }
    linhas.push(html`<tr>${celulas}</tr>`);
  }
  const cab = [1, 2, 3, 4, 5, 6, 0].map((i) => html`<th scope="col">${DIAS_CURTOS[i]}</th>`);
  const titulo = `${MESES[Number(primeiro.slice(5, 7)) - 1]} de ${primeiro.slice(0, 4)}`;
  return html`${barraData("mes", dia, titulo, somarMeses(primeiro, -1), somarMeses(primeiro, 1), "Mês anterior", "Próximo mês")}
<table class="month"><caption class="sr-only">Calendário de ${titulo}. O número em destaque é a quantidade de ensaios do dia.</caption>
<thead><tr>${cab}</tr></thead><tbody>${linhas}</tbody></table>
<p class="note">Toque em um dia para ver os ensaios. Na lista do computador, (Ext.) e contorno tracejado marcam ensaios externos.</p>`;
}

export async function rotaAgenda(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  if (!casar("agenda", url.pathname)) return null;
  const banco = config.banco;
  if (!banco) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return textoSimples(405, "Metodo nao permitido.");
  const g = await exigirSessao(request, config);
  if ("resposta" in g) return g.resposta;
  const s = g.sessao; // o estudio vem SEMPRE da sessao
  const hoje = partesSaoPaulo(new Date()).data;
  const v = url.searchParams.get("visao") ?? "dia";
  const visao: Visao = (VISOES as readonly string[]).includes(v) ? (v as Visao) : "dia"; // dia e o padrao (celular)
  const dia = diaValido(url.searchParams.get("data")) ?? hoje;
  const { de, ate } = periodoDaVisao(visao, dia);
  const ensaios = await listarEnsaiosPeriodo(banco, s.estudioId, de, ate);
  const corpo = visao === "dia" ? visaoDia(ensaios, dia, hoje) : visao === "semana" ? visaoSemana(ensaios, dia, hoje) : visaoMes(ensaios, dia, hoje);
  return htmlResp(pagina({
    titulo: "Agenda", estudio: s.estudioNome, ativo: "agenda",
    conteudo: html`<h1>Agenda</h1>${navegacao(visao, dia, hoje)}${corpo}<p class="actions-topo"><a class="btn" href="/ensaios/novo">+ Novo ensaio</a></p>`,
  }));
}
