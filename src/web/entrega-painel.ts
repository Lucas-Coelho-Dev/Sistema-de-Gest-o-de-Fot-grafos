// Tela "Entrega das fotos finais" da FOTOGRAFA (G12, TSK-0064; design/painel/entregas.html): situacao e prazo, marcar as fotos entregues
// (padrao = a selecao da cliente), liberar com a confirmacao "pagamento conferido", prorrogar, substituir a alta pela editada e excluir foto.
// Telas e textos honestos: a liberacao e MANUAL (o financeiro vem em outra etapa) e o sistema nao confere pagamento.
import { formatarBytes } from "../nucleo/cota.ts";
import { PRAZO_ENTREGA_PADRAO_DIAS, PRORROGACOES_TELA, type EstadoEntrega } from "../nucleo/entrega.ts";
import type { Galeria } from "../nucleo/galerias.ts";
import { formatarData, formatarDataHora } from "./formatar.ts";
import { html, type HtmlSeguro } from "./html.ts";
import { alerta, pagina } from "./pagina.ts";
import type { SessaoAtiva } from "./rotas-auth.ts";

/** "dd/mm" (dia e mes, fuso de Sao Paulo) de um instante: o "Baixe ate dd/mm" mostrado a cliente e a fotografa. */
export const diaMes = (d: Date | string): string => formatarData(new Date(d)).slice(0, 5);

export interface MensagensEntrega { ok?: string; erro?: string }

function blocoSituacao(g: Galeria, e: EstadoEntrega): HtmlSeguro {
  if (e.liberada_em === null) {
    return html`<section class="card" aria-labelledby="h-sit"><h2 id="h-sit">Situação</h2>
<p><span class="chip st-aguardando"><span aria-hidden="true">…</span> Ainda não liberada</span></p>
<p class="muted">A cliente não consegue baixar nenhuma foto final. Marque as fotos, confira o pagamento por fora do sistema e libere abaixo.</p>
<p class="muted small">${e.selecao_enviada ? "A cliente já enviou a seleção." : "A cliente ainda não enviou a seleção."}</p></section>`;
  }
  const prazoAcabou = e.encerrada;
  return html`<section class="card" aria-labelledby="h-sit"><h2 id="h-sit">Situação</h2>
<p>${prazoAcabou ? html`<span class="chip st-cancelado"><span aria-hidden="true">✕</span> Prazo encerrado</span>` : html`<span class="chip st-confirmado"><span aria-hidden="true">✓</span> Liberada</span>`}
 <strong id="entrega-prazo">${prazoAcabou ? "Encerrou" : "Baixe até"} ${diaMes(e.expira_em!)}</strong></p>
<dl class="kv"><dt>Liberada em</dt><dd>${formatarDataHora(e.liberada_em)}${e.liberada_por_nome ? html` por ${e.liberada_por_nome}` : ""}</dd>
<dt>Pagamento</dt><dd>Conferido por quem liberou (a confirmação ficou registrada)</dd>
<dt>Fim do prazo</dt><dd>${formatarDataHora(e.expira_em!)}</dd>
<dt>Prorrogações</dt><dd>${e.prorrogacoes}</dd>
<dt>Downloads</dt><dd id="entrega-downloads">${e.downloads}</dd></dl>
<p class="muted small">Depois do prazo os arquivos são apagados automaticamente (a limpeza só apaga de verdade quando for ligada de forma explícita; veja o README).</p></section>`;
}

function blocoLiberar(g: Galeria, e: EstadoEntrega, marcadas: number): HtmlSeguro {
  if (e.liberada_em !== null) return html``;
  if (g.estado !== "publicada") return html`<section class="card" aria-labelledby="h-lib"><h2 id="h-lib">Liberar entrega</h2>${alerta("info", "Publique a galeria primeiro.", " A cliente só abre a galeria depois que ela é publicada.")}</section>`;
  return html`<section class="card" aria-labelledby="h-lib"><h2 id="h-lib">Liberar entrega</h2>
<p>Ao liberar, a cliente passa a poder baixar as fotos <strong>marcadas como entregues</strong> (${marcadas}), sem marca d'água, até o fim do prazo. A liberação é manual: o sistema não confere pagamento. Confirme abaixo que você conferiu.</p>
<form method="post" action="/galerias/${g.id}/entrega/liberar" novalidate>
<div class="choice"><input id="pagamento_conferido" type="checkbox" name="pagamento_conferido" value="1" required><label for="pagamento_conferido">Pagamento conferido: confirmo que o pagamento desta entrega foi conferido por mim</label></div>
<div class="field"><label for="dias">Prazo para baixar (dias)</label><input type="number" id="dias" name="dias" value="${PRAZO_ENTREGA_PADRAO_DIAS}" min="1" max="90" inputmode="numeric"></div>
<p class="muted small">Se nenhuma foto estiver marcada, as fotos escolhidas pela cliente na seleção serão marcadas automaticamente.</p>
<button class="btn" type="submit">Liberar entrega</button></form></section>`;
}

function blocoProrrogar(g: Galeria, e: EstadoEntrega): HtmlSeguro {
  if (e.liberada_em === null) return html``;
  return html`<section class="card" aria-labelledby="h-pro"><h2 id="h-pro">${e.encerrada ? "Reabrir o download" : "Prorrogar o prazo"}</h2>
<p class="muted">${e.encerrada ? "O prazo acabou. Enquanto os arquivos ainda não foram apagados, dá para reabrir." : "A cliente continua com o mesmo link e passa a ver o novo prazo."} Cada prorrogação fica registrada no histórico de ações.</p>
<form method="post" action="/galerias/${g.id}/entrega/prorrogar" class="actions" novalidate>
<div class="field"><label for="prorrogar-dias">Prorrogar por</label><select id="prorrogar-dias" name="dias">${PRORROGACOES_TELA.map((d) => html`<option value="${d}">${d} dias</option>`)}</select></div>
<button class="btn" type="submit">${e.encerrada ? "Reabrir download" : "Prorrogar prazo"}</button></form></section>`;
}

function blocoFotos(g: Galeria, e: EstadoEntrega, miniaturas: Record<string, string>): HtmlSeguro {
  const marcadas = e.fotos.filter((f) => f.entregue).length;
  return html`<section class="card" aria-labelledby="h-fotos"><h2 id="h-fotos">Fotos entregues</h2>
<p class="muted" id="entrega-contagem">${marcadas} de ${e.fotos.length} ${e.fotos.length === 1 ? "foto marcada" : "fotos marcadas"} para entrega. Só as marcadas podem ser baixadas pela cliente${e.liberada_em !== null ? "; tirar a marca derruba o download na hora" : ""}.</p>
<form method="post" action="/galerias/${g.id}/entrega/marcar" id="form-marcar" class="actions" novalidate>
<button class="btn" type="submit" name="acao" value="salvar">Salvar marcação</button>
${e.selecao_enviada ? html`<button class="btn btn-secondary" type="submit" name="acao" value="selecao">Marcar as escolhidas pela cliente</button>` : ""}</form>
<div id="subst-aviso" class="alert" role="status" hidden></div>
${e.fotos.length === 0 ? html`<p class="muted">Nenhuma foto pronta nesta galeria.</p>` : html`<ul class="ent-painel-lista" id="entrega-fotos">${e.fotos.map((f, i) => html`<li class="ent-painel-item">
${miniaturas[f.id] ? html`<img src="${miniaturas[f.id]}" alt="Foto ${i + 1} de ${e.fotos.length}: ${f.nome_exibicao}" width="${f.largura}" height="${f.altura}" loading="lazy" decoding="async">` : html`<span class="foto-sem">Sem miniatura</span>`}
<div class="choice"><input type="checkbox" id="ent-${f.id}" name="foto" value="${f.id}" form="form-marcar"${f.entregue ? html` checked` : ""}><label for="ent-${f.id}">${f.nome_exibicao}${f.na_selecao ? html` <span class="chip" title="Escolhida pela cliente">Escolhida</span>` : ""}</label></div>
<p class="muted small">Alta: ${f.alta_bytes === null ? "sem arquivo" : formatarBytes(f.alta_bytes)}</p>
<div class="subst actions"><input type="file" class="subst-arquivo" accept="image/jpeg,.jpg,.jpeg" hidden>
<button type="button" class="btn btn-secondary btn-sm subst-botao" data-galeria="${g.id}" data-foto="${f.id}" hidden aria-label="Substituir a alta da foto ${i + 1} pela versão editada">Substituir a alta</button></div>
<details><summary>Excluir foto</summary>
<form method="post" action="/galerias/${g.id}/fotos/${f.id}/excluir"><p class="muted small">Apaga a prévia, a miniatura e a alta desta foto e devolve o espaço. Não dá para desfazer.</p>
<div class="choice"><input type="checkbox" id="exc-${f.id}" name="confirmar" value="sim" required><label for="exc-${f.id}">Entendi: a foto ${i + 1} será apagada e não dá para recuperar</label></div>
<button class="btn btn-danger btn-sm" type="submit" aria-label="Confirmar a exclusão da foto ${i + 1}">Excluir esta foto</button></form></details>
</li>`)}</ul>`}
<script src="/assets/entrega-painel.js" defer></script></section>`;
}

export function paginaEntregaPainel(s: SessaoAtiva, g: Galeria, e: EstadoEntrega, miniaturas: Record<string, string>, m: MensagensEntrega = {}): string {
  const marcadas = e.fotos.filter((f) => f.entregue).length;
  return pagina({
    titulo: `Entrega: ${g.titulo}`, estudio: s.estudioNome, ativo: "galerias", voltar: { rotulo: "Galeria", href: `/galerias/${g.id}` },
    conteudo: html`<h1>Entrega das fotos finais</h1>
<p class="muted">${g.titulo} · ${g.cliente_nome}</p>
${m.ok ? alerta("ok", m.ok) : ""}${m.erro ? alerta("error", m.erro) : ""}
${blocoSituacao(g, e)}
${blocoLiberar(g, e, marcadas)}
${blocoProrrogar(g, e)}
${blocoFotos(g, e, miniaturas)}`,
  });
}
