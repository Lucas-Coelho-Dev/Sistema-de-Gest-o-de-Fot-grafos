// Inicio (US-E1-09): /inicio. Somente leitura, login obrigatorio, estudio sempre o da sessao. Horarios em America/Sao_Paulo.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import { formatarTipo } from "../nucleo/clientes.ts";
import { dadosInicio, type DadosInicio } from "../nucleo/inicio.ts";
import { diaDaSemana, diaDoInstante, type EnsaioAgenda } from "../nucleo/agenda.ts";
import { partesSaoPaulo } from "../nucleo/fuso.ts";
import { html, type HtmlSeguro } from "./html.ts";
import { MSG } from "./mensagens.ts";
import { botao, cartao, pagina } from "./pagina.ts";
import { diaMes } from "./entrega-painel.ts";
import { chipStatus, rotuloLocal } from "./rotas-ensaios.ts";
import { exigirSessao, htmlResp, textoSimples, type SessaoAtiva } from "./rotas-auth.ts";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const br = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const hora = (i: Date | string) => partesSaoPaulo(new Date(i)).hora;

const item = (e: EnsaioAgenda, comDia: boolean): HtmlSeguro => html`<li><a class="row" href="/ensaios/${e.id}"><span><strong>${comDia ? `${br(diaDoInstante(e.inicio))} ` : ""}${hora(e.inicio)}</strong> ${e.cliente_nome}</span><span class="muted">${formatarTipo(e.tipo)} · ${rotuloLocal(e.local_tipo)}</span>${chipStatus(e.status)}</a></li>`;

function lista(itens: HtmlSeguro[], vazio: string): HtmlSeguro {
  return itens.length === 0 ? html`<p class="muted">${vazio}</p>` : html`<ul class="list">${itens}</ul>`;
}

/** Avisos de 7 e 2 dias (G13): arquivos que vao sair do ar. Urgente (ate 2 dias) leva alerta de aviso; o resto, informativo. */
function avisosDePrazoTela(d: DadosInicio): HtmlSeguro {
  if (d.avisosPrazo.length === 0) return html``;
  const dias = (n: number) => (n <= 1 ? "1 dia" : `${n} dias`);
  return html`<section class="card" aria-labelledby="h-prazos" id="avisos-prazo"><h2 id="h-prazos">Arquivos que vão sair do ar</h2>
<ul class="list">${d.avisosPrazo.map((a) => html`<li><a class="row" href="/galerias/${a.galeriaId}${a.tipo === "alta" ? "/entrega" : ""}"><span><strong>${a.clienteNome}</strong> <span class="muted">· ${a.titulo}</span></span><span class="muted">${a.tipo === "alta" ? "A alta sai" : "As prévias saem"} em ${dias(a.dias)}, dia ${diaMes(a.expiraEm)}</span><span class="chip ${a.urgente ? "st-faltou" : "st-aguardando"}"><span aria-hidden="true">${a.urgente ? "!" : "…"}</span> ${a.urgente ? "Urgente: 2 dias ou menos" : "Aviso: 7 dias"}</span></a></li>`)}</ul>
<p class="muted small">Você pode prorrogar o prazo na tela de Entrega. Passado o prazo, o sistema apaga os arquivos (só quando a limpeza automática estiver ligada).</p></section>`;
}

export function telaInicio(s: SessaoAtiva, d: DadosInicio | null): string {
  const saudacao = html`<h1>Olá, ${s.usuarioNome}!</h1>`;
  if (!d) return pagina({ titulo: "Início", estudio: s.estudioNome, ativo: "inicio", conteudo: html`${saudacao}<p class="muted">${MSG.emBreve}</p>` });
  const dataTexto = `${DIAS[diaDaSemana(d.hoje)]}, ${br(d.hoje)}`;
  return pagina({
    titulo: "Início",
    estudio: s.estudioNome,
    ativo: "inicio",
    dataTexto,
    conteudo: html`${saudacao}
${avisosDePrazoTela(d)}
<div class="actions actions-topo">${botao("+ Novo ensaio", "/ensaios/novo")}${botao("+ Nova cliente", "/clientes/novo", "secondary")}</div>
<div class="grid-2">
${cartao("Ensaios de hoje", lista(d.ensaiosHoje.map((e) => item(e, false)), "Nenhum ensaio hoje."))}
${cartao("Próximos 7 dias", lista(d.proximos.map((e) => item(e, true)), "Nenhum ensaio nos próximos 7 dias."))}
</div>
${cartao(`Aguardando sinal há mais de ${d.prazoSinalDias === 1 ? "1 dia" : `${d.prazoSinalDias} dias`}`, lista(d.esperandoSinal.map((e) => html`<li><a class="row" href="/ensaios/${e.id}"><span><strong>${e.cliente_nome}</strong> <span class="muted">· ensaio em ${br(diaDoInstante(e.inicio))} ${hora(e.inicio)}</span></span><span class="muted">aguardando há ${e.dias === 1 ? "1 dia" : `${e.dias} dias`}</span>${chipStatus(e.status)}</a></li>`), "Nenhum ensaio esperando sinal além do prazo."))}
<div class="grid-2">
${cartao("Dinheiro", html`<p class="muted">${MSG.emBreve}</p>`)}
${cartao("Galerias", html`<p class="muted">${MSG.emBreve}</p>`)}
</div>`,
  });
}

export async function rotaInicio(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  if (!casar("inicio", url.pathname)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return textoSimples(405, "Metodo nao permitido.");
  const g = await exigirSessao(request, config);
  if ("resposta" in g) return g.resposta;
  const s = g.sessao; // o estudio vem SEMPRE da sessao
  const dados = config.banco ? await dadosInicio(config.banco, s.estudioId, (config.arquivos?.agora ?? (() => new Date()))()) : null;
  return htmlResp(telaInicio(s, dados));
}
