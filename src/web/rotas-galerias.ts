// Telas de galeria do painel (G03 e G06, TSK-0055/TSK-0058): lista, criar a partir do ensaio, ficha, editar, publicar, despublicar e
// "ver como a cliente". Login obrigatorio, POST com checagem de origem, estudio SEMPRE o da sessao (nenhum campo o define).
// "Ver como a cliente" usa a sessao da FOTOGRAFA (links de arquivo do tipo "previa"): nunca cria link nem sessao de cliente.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import { formatarTipo } from "../nucleo/clientes.ts";
import { lerCota, situacaoCota, type SituacaoCota } from "../nucleo/cota.ts";
import {
  CAMPOS_GALERIA, MENSAGEM_JA_EXISTE, PADRAO_INTENSIDADE, PADRAO_LIMITE_FINAIS, PADRAO_LIMITE_PREVIAS, PADRAO_PREVIAS_DIAS,
  codigoEnsaio, criarGaleria, despublicarGaleria, editarGaleria, ensaiosSemGaleria, listarFotosTx, listarGalerias, obterEnsaioParaGaleria,
  obterGaleria, obterGaleriaTx, publicarGaleria, rotuloEstado, textoMarcaPadrao, validarGaleria,
  type EntradaGaleria, type FotoDaGaleria, type Galeria,
} from "../nucleo/galerias.ts";
import {
  dadosParaMensagemTx, gerarLinkGaleria, listarLinksTx, mensagensDoLink, parametrosCliente, revogarLinkGaleria, type LinkResumo, type ResultadoGerarLink,
} from "../nucleo/galeria-cliente.ts";
import {
  LIMITE_LINHA_DO_TEMPO, ROTULO_TIPO_APARELHO, TEXTO_O_QUE_NAO_FAZ, TIPOS_ACESSO_ROTULO, linhaDoTempoTx, resumoAcessosTx, selecaoDaGaleriaTx, textoDaSelecao,
  type LinhaDoTempo, type ResumoAcessos, type SelecaoDaGaleria,
} from "../nucleo/galeria-acessos.ts";
import { diasValidos, estadoEntregaTx, liberarEntrega, marcarEntrega, prorrogarEntrega, PRAZO_ENTREGA_MAX_DIAS, PRORROGACAO_MAX_DIAS } from "../nucleo/entrega.ts";
import { excluirGaleria } from "../nucleo/fotos.ts";
import { diaMes, paginaEntregaPainel, type MensagensEntrega } from "./entrega-painel.ts";
import { formatarData, formatarDataHora } from "./formatar.ts";
import { html, type HtmlSeguro } from "./html.ts";
import { assinadorDaFotografa } from "./links-pagina.ts";
import { MSG } from "./mensagens.ts";
import { alerta, campoSelecao, campoTexto, icone, pagina, resumoErros } from "./pagina.ts";
import { jsonErro, jsonResp } from "./respostas.ts";
import { exigirSessao, htmlResp, lerFormulario, redirecionar, textoSimples, type SessaoAtiva } from "./rotas-auth.ts";
import { hrefSeguro, origemConfere } from "./seguranca.ts";

const CLASSE_ESTADO: Record<string, string> = { rascunho: "st-aguardando", publicada: "st-confirmado", despublicada: "gal-despublicada", encerrada: "st-cancelado" };
const ICONE_ESTADO: Record<string, string> = { rascunho: "…", publicada: "✓", despublicada: "‖", encerrada: "✕" };

export function chipEstadoGaleria(estado: string): HtmlSeguro {
  return html`<span class="chip ${CLASSE_ESTADO[estado] ?? ""}"><span aria-hidden="true">${ICONE_ESTADO[estado] ?? ""}</span> ${rotuloEstado(estado)}</span>`;
}

/** Aviso sobre o que a protecao faz e NAO faz (texto honesto; a varredura T3 confere todas as telas). */
export function avisoProtecao(): HtmlSeguro {
  return html`<div class="alert alert-info" role="note">${icone("info")}<div class="alert-texto"><strong>O que a proteção faz e o que não faz</strong>
A marca d'água com o nome da cliente, a prévia reduzida e o registro de acessos dificultam o uso indevido e permitem rastrear. O site não impede print nem foto da tela.</div></div>`;
}

/** Cartao da ficha que leva a tela de entrega (G12): estado e prazo em uma linha. */
function blocoEntregaFicha(g: Galeria): HtmlSeguro {
  const lib = g.entrega_liberada_em !== null;
  const acabou = lib && g.entrega_expira_em !== null && new Date(g.entrega_expira_em).getTime() <= Date.now();
  return html`<section class="card" aria-labelledby="h-entf"><h2 id="h-entf">Entrega das fotos finais</h2>
<p class="muted" id="entrega-resumo">${!lib ? "Ainda não liberada: a cliente não consegue baixar nenhuma foto final." : acabou ? html`Prazo encerrado em ${diaMes(g.entrega_expira_em!)}.` : html`Liberada. Baixe até ${diaMes(g.entrega_expira_em!)}.`}</p>
<div class="actions"><a class="btn" href="/galerias/${g.id}/entrega">Abrir a entrega</a></div></section>`;
}

/** Excluir a galeria inteira (G13): devolve o espaco. Pede o nome da cliente, como a publicacao. */
function blocoExcluirGaleria(g: Galeria, erro?: string): HtmlSeguro {
  return html`<section class="card" aria-labelledby="h-exc"><h2 id="h-exc">Excluir a galeria</h2>
${erro ? alerta("error", erro) : ""}<details${erro ? html` open` : ""}><summary>Excluir todas as fotos desta galeria</summary>
<form method="post" action="/galerias/${g.id}/excluir" novalidate>
<p>Apaga as prévias, miniaturas e altas, devolve o espaço de armazenamento, cancela o link da cliente e encerra a galeria. O histórico de acessos e de ações continua. <strong>Não dá para desfazer.</strong> Para confirmar, digite o nome da cliente: <strong>${g.cliente_nome}</strong>.</p>
${campoTexto({ id: "excluir_nome", nome: "confirmar_nome", rotulo: "Nome da cliente", valor: "", obrigatorio: true, autocompletar: "off" })}
<button class="btn btn-danger" type="submit">Excluir a galeria</button></form></details></section>`;
}

function blocoCota(s: SituacaoCota): HtmlSeguro {
  const aviso = s.nivel === "ok" ? "" : alerta(s.nivel === "cheia" ? "error" : "warn", s.nivel === "cheia" ? "Espaço cheio" : s.nivel === "aviso2" ? "Espaço quase no fim" : "Espaço acima de 80%", html` ${s.mensagem}`);
  return html`<section class="card" aria-labelledby="h-esp"><h2 id="h-esp">Espaço de armazenamento</h2>
<progress class="cota" max="100" value="${Math.min(100, Math.floor(s.porcento))}" aria-label="Espaço usado do estúdio">${Math.floor(s.porcento)}%</progress>
<p class="muted small" id="cota-texto">${s.mensagem}</p>${aviso}</section>`;
}

function listaGalerias(s: SessaoAtiva, itens: Awaited<ReturnType<typeof listarGalerias>>, cota: SituacaoCota | null): string {
  return pagina({
    titulo: "Galerias",
    estudio: s.estudioNome,
    ativo: "galerias",
    conteudo: html`<h1>Galerias</h1>
<p class="muted">Cada ensaio tem uma galeria por vez. Você envia as fotos, confere como a cliente verá e só então publica.</p>
${avisoProtecao()}
<div class="actions actions-topo"><a class="btn" href="/galerias/nova">Nova galeria</a></div>
${cota ? blocoCota(cota) : ""}
<section class="card" aria-labelledby="h-gals"><h2 id="h-gals">Galerias do estúdio</h2>
${itens.length === 0 ? html`<p class="muted">Nenhuma galeria ainda. Crie a primeira a partir de um ensaio.</p>`
    : html`<ul class="list">${itens.map((g) => html`<li><a class="row row-gal" href="/galerias/${g.id}"><span><strong>${g.titulo}</strong><br><span class="muted small">${g.cliente_nome} · ${g.fotos} ${g.fotos === 1 ? "foto" : "fotos"}</span></span>${chipEstadoGaleria(g.estado)}</a></li>`)}</ul>`}
</section>`,
  });
}

interface OpcoesFormulario { titulo: string; acao: string; valores: EntradaGaleria; erros: Record<string, string>; voltar: { rotulo: string; href: string }; botao: string; contexto?: HtmlSeguro; aviso?: HtmlSeguro; ocultos?: HtmlSeguro }

function formularioGaleria(s: SessaoAtiva, o: OpcoesFormulario): string {
  const v = (k: string) => (o.valores[k] ?? "").slice(0, 300);
  return pagina({
    titulo: o.titulo,
    estudio: s.estudioNome,
    ativo: "galerias",
    voltar: o.voltar,
    conteudo: html`<h1>${o.titulo}</h1>
${o.contexto ?? ""}${o.aviso ?? ""}
${resumoErros(CAMPOS_GALERIA.filter((c) => o.erros[c]).map((c) => ({ campo: c, texto: o.erros[c] })))}
<form method="post" action="${o.acao}" novalidate>${o.ocultos ?? ""}
<section class="card"><h2>Galeria</h2>
${campoTexto({ id: "titulo", nome: "titulo", rotulo: "Nome da galeria", valor: v("titulo"), obrigatorio: true, erro: o.erros.titulo, autocompletar: "off" })}
${campoTexto({ id: "texto_marca", nome: "texto_marca", rotulo: "Texto da marca d'água", valor: v("texto_marca"), obrigatorio: true, erro: o.erros.texto_marca, dica: "Até 80 caracteres. Padrão: nome da cliente e código do ensaio. Não use CPF nem telefone.", autocompletar: "off" })}
${campoTexto({ id: "intensidade", nome: "intensidade", rotulo: "Intensidade da marca (1 a 100)", tipo: "number", valor: v("intensidade"), erro: o.erros.intensidade, dica: "Quanto maior, mais visível a marca sobre a foto.", autocompletar: "off" })}
<div class="grid-3">
${campoTexto({ id: "limite_previas", nome: "limite_previas", rotulo: "Limite de prévias", tipo: "number", valor: v("limite_previas"), erro: o.erros.limite_previas, autocompletar: "off" })}
${campoTexto({ id: "limite_finais", nome: "limite_finais", rotulo: "Limite de fotos finais", tipo: "number", valor: v("limite_finais"), erro: o.erros.limite_finais, autocompletar: "off" })}
${campoTexto({ id: "previas_dias", nome: "previas_dias", rotulo: "Prévias disponíveis por (dias)", tipo: "number", valor: v("previas_dias"), erro: o.erros.previas_dias, autocompletar: "off" })}
</div>
<div class="choice"><input id="exige_codigo" type="checkbox" name="exige_codigo" value="1"${o.valores.exige_codigo === "1" ? html` checked` : ""}><label for="exige_codigo">Pedir código de 6 dígitos da cliente (enviado em mensagem separada do link)</label></div>
<div class="actions"><button class="btn" type="submit">${o.botao}</button><a class="btn btn-secondary" href="${o.voltar["href"]}">Cancelar</a></div>
</section>
</form>`,
  });
}

const entradaDe = (g: Galeria): EntradaGaleria => ({
  titulo: g.titulo, texto_marca: g.texto_marca, intensidade: String(g.intensidade_marca), limite_previas: String(g.limite_previas),
  limite_finais: String(g.limite_finais), previas_dias: String(g.previas_dias), exige_codigo: g.exige_codigo ? "1" : "",
});

function lerCampos(f: URLSearchParams): EntradaGaleria {
  const e: EntradaGaleria = {};
  for (const c of CAMPOS_GALERIA) e[c] = f.get(c) ?? ""; // so os campos conhecidos; estudio_id e outros enviados sao ignorados
  return e;
}

function fichaGaleria(s: SessaoAtiva, g: Galeria, fotos: FotoDaGaleria[], miniaturas: Record<string, string>, extras: { salvo?: boolean; linkCancelado?: boolean; links?: LinkResumo[]; erroPublicar?: string; erroExcluir?: string; nomeDigitado?: string; cota: SituacaoCota | null; envioDisponivel: boolean; maxArquivo: number; resumo?: ResumoAcessos; selecao?: SelecaoDaGaleria }): string {
  const prontas = fotos.filter((f) => f.estado === "pronta");
  const outras = fotos.filter((f) => f.estado !== "pronta");
  const restantes = Math.max(0, g.limite_previas - fotos.filter((f) => f.estado === "pronta" || f.estado === "enviando").length);
  const encerrada = g.estado === "encerrada";
  const publicavel = g.estado === "rascunho" || g.estado === "despublicada";
  return pagina({
    titulo: g.titulo,
    estudio: s.estudioNome,
    ativo: "galerias",
    voltar: { rotulo: "Galerias", href: "/galerias" },
    conteudo: html`<h1>${g.titulo}</h1>
${extras.salvo ? alerta("ok", MSG.salvoComSucesso) : ""}${extras.linkCancelado ? alerta("ok", "Link cancelado.", html` Quem estava com a galeria aberta perde o acesso na próxima vez que tocar em qualquer coisa.`) : ""}
<p>${chipEstadoGaleria(g.estado)} <span class="muted">${g.cliente_nome} · ${formatarTipo(g.ensaio_tipo)} · ${formatarData(new Date(g.ensaio_inicio))}</span></p>
<div class="actions actions-topo">${encerrada ? "" : html`<a class="btn btn-secondary" href="/galerias/${g.id}/editar">Editar configuração</a>`}<a class="btn btn-secondary" href="/galerias/${g.id}/ver">Ver como a cliente</a><a class="btn btn-secondary" href="/ensaios/${g.ensaio_id}">Abrir o ensaio</a></div>
${avisoProtecao()}
<div class="grid-2">
<section class="card" aria-labelledby="h-cfg"><h2 id="h-cfg">Configuração</h2>
<dl class="kv"><dt>Texto da marca</dt><dd>${g.texto_marca}</dd><dt>Intensidade</dt><dd>${g.intensidade_marca} de 100</dd>
<dt>Limite de prévias</dt><dd>${g.limite_previas}</dd><dt>Limite de finais</dt><dd>${g.limite_finais}</dd>
<dt>Prévias ficam por</dt><dd>${g.previas_dias} dias após publicar</dd><dt>Código de 6 dígitos</dt><dd>${g.exige_codigo ? "Sim" : "Não"}</dd>
<dt>Código do ensaio</dt><dd>#${codigoEnsaio(g.ensaio_id)}</dd></dl></section>
<section class="card" aria-labelledby="h-pub"><h2 id="h-pub">Publicação</h2>
${g.estado === "publicada" ? html`<p>A galeria está <strong>publicada</strong>${g.previas_expira_em ? html`; as prévias ficam disponíveis até ${formatarData(new Date(g.previas_expira_em))}` : ""}. Agora confira o que a cliente vai ver em <a href="/galerias/${g.id}/ver">Ver como a cliente</a> e, só depois, use o bloco "Link da cliente" abaixo para gerar e enviar o acesso.</p>
<form method="post" action="/galerias/${g.id}/despublicar"><button class="btn btn-danger" type="submit">Despublicar</button></form>`
    : publicavel ? (g.fotos < 1 ? html`<p class="muted">Envie pelo menos uma foto e espere ela ficar pronta para poder publicar.</p>`
      : html`${extras.erroPublicar ? alerta("error", extras.erroPublicar) : ""}<form method="post" action="/galerias/${g.id}/publicar" novalidate>
<p>Para publicar, digite o nome da cliente: <strong>${g.cliente_nome}</strong>. Depois de publicar, confira o que ela vai ver em <strong>Ver como a cliente</strong> e só então gere o link para a cliente.</p>
${campoTexto({ id: "confirmar_nome", nome: "confirmar_nome", rotulo: "Nome da cliente", valor: extras.nomeDigitado ?? "", obrigatorio: true, autocompletar: "off" })}
<button class="btn" type="submit">Publicar galeria</button></form>`)
      : html`<p class="muted">Galeria encerrada.</p>`}
</section>
</div>
${encerrada ? "" : blocoEntregaFicha(g)}
${g.estado === "publicada" && extras.resumo ? alertaDeAparelhos(g, extras.resumo) : ""}
${g.estado === "publicada" ? blocoLinkCliente(g, extras.links ?? []) : ""}
${g.estado !== "rascunho" && extras.resumo && extras.selecao ? blocoAcessosESelecao(g, extras.resumo, extras.selecao) : ""}
${extras.cota ? blocoCota(extras.cota) : ""}
<section class="card" aria-labelledby="h-fotos"><h2 id="h-fotos">Fotografias</h2>
<p class="muted" id="contagem-fotos">${prontas.length} de ${g.limite_previas} prévias prontas.</p>
${prontas.length === 0 ? html`<p class="muted">Nenhuma foto pronta ainda.</p>` : html`<ul class="fotos-grade">${prontas.map((f, i) => html`<li class="foto-item">${miniaturas[f.id] ? html`<img src="${miniaturas[f.id]}" alt="Foto ${i + 1} de ${prontas.length}: ${f.nome_exibicao}" width="${f.largura}" height="${f.altura}" loading="lazy" decoding="async">` : html`<span class="foto-sem">Sem miniatura</span>`}<span class="foto-n">${String(i + 1).padStart(2, "0")}</span></li>`)}</ul>`}
${outras.length > 0 ? html`<p class="muted small">Envios não concluídos: ${outras.map((f) => `${f.nome_exibicao} (${f.estado === "falhou" ? "falhou" : "enviando"})`).join(", ")}.</p>` : ""}
</section>
${encerrada ? "" : blocoExcluirGaleria(g, extras.erroExcluir)}
${encerrada ? "" : extras.envioDisponivel ? html`<section class="card" aria-labelledby="h-env"><h2 id="h-env">Enviar fotos</h2>
<div id="envio" data-galeria="${g.id}" data-marca="${g.texto_marca}" data-intensidade="${g.intensidade_marca}" data-restantes="${restantes}" data-max-arquivo="${extras.maxArquivo}">
<p>Escolha as fotos em JPEG. Cada foto gera a prévia com a marca e a miniatura aqui no seu navegador; a original fica guardada só para a entrega. Use o Chrome ou o Edge atualizados, no computador.</p>
<div class="soltar" id="envio-soltar"><p>Arraste as fotos para cá ou use o botão.</p><button class="btn" type="button" id="envio-escolher">Escolher fotos</button>
<input type="file" id="envio-arquivos" accept="image/jpeg,.jpg,.jpeg" multiple hidden></div>
<p id="envio-resumo" role="status" aria-live="polite" class="muted"></p>
<ul id="envio-lista" class="envio-lista"></ul>
<div class="actions"><button class="btn btn-secondary" type="button" id="envio-repetir" hidden>Tentar de novo só as que falharam</button><button class="btn" type="button" id="envio-atualizar" hidden>Ver as fotos enviadas</button></div>
</div></section>
<script src="/assets/envio.js" defer></script>` : html`<section class="card"><h2>Enviar fotos</h2><p class="muted">O armazenamento de fotos não está configurado neste servidor.</p></section>`}`,
  });
}

/** Alerta de aparelhos (G11): aparece quando os aparelhos distintos passam do limiar. Revogar e Novo link funcionam daqui (mesmas rotas da ficha). */
export function alertaDeAparelhos(g: Galeria, r: ResumoAcessos): HtmlSeguro {
  if (!r.alerta) return html``;
  return html`<div class="alert alert-warn" role="alert" id="alerta-aparelhos">${icone("aviso")}<div class="alert-texto"><strong>Este link foi aberto em ${r.aparelhos.length} aparelhos diferentes.</strong>
O alerta dispara acima de ${r.limiar} aparelhos. Pode ser a família olhando junto ou o link ter sido repassado. Se não for esperado, revogue o link ou gere um novo: quem estava com o link antigo perde o acesso.
<div class="actions"><form method="post" action="/galerias/${g.id}/link/revogar"><button class="btn btn-danger" type="submit">Revogar</button></form><form method="post" action="/galerias/${g.id}/link"><button class="btn" type="submit">Novo link</button></form></div></div></div>`;
}

function resumoDeTipos(r: ResumoAcessos): string {
  const partes = Object.entries(r.porTipo).map(([t, n]) => `${n} ${ROTULO_TIPO_APARELHO[t] ?? t}`);
  return partes.length === 0 ? "nenhum aparelho ainda" : partes.join(", ");
}

function blocoAcessosESelecao(g: Galeria, r: ResumoAcessos, s: SelecaoDaGaleria): HtmlSeguro {
  return html`<section class="card" aria-labelledby="h-acessos"><h2 id="h-acessos">Acessos e seleção da cliente</h2>
<p>${r.aparelhos.length === 0 ? "Ninguém abriu o link atual ainda." : html`${r.aparelhos.length} ${r.aparelhos.length === 1 ? "aparelho abriu" : "aparelhos abriram"} o link atual (${resumoDeTipos(r)}).`}
${s.enviada ? html` A cliente <strong>enviou a seleção</strong>: ${s.total} ${s.total === 1 ? "foto" : "fotos"}${s.extras > 0 ? html`, ${s.extras} ${s.extras === 1 ? "extra" : "extras"}` : ""}.` : html` A seleção ainda não foi enviada${s.atuais.length > 0 ? html` (${s.atuais.length} ${s.atuais.length === 1 ? "foto escolhida" : "fotos escolhidas"} até agora)` : ""}.`}</p>
<div class="actions"><a class="btn btn-secondary" href="/galerias/${g.id}/selecao">Ver a seleção</a><a class="btn btn-secondary" href="/galerias/${g.id}/acessos">Ver os acessos</a><a class="btn btn-secondary" href="/galerias/${g.id}/protecao">Proteção desta galeria</a></div></section>`;
}

function paginaSelecao(s: SessaoAtiva, g: Galeria, sel: SelecaoDaGaleria): string {
  return pagina({
    titulo: `Seleção: ${g.titulo}`, estudio: s.estudioNome, ativo: "galerias", voltar: { rotulo: "Galeria", href: `/galerias/${g.id}` },
    conteudo: html`<h1>Seleção da cliente</h1>
<p class="muted">${g.titulo} · ${g.cliente_nome}</p>
${sel.enviada ? html`<section class="card" aria-labelledby="h-sel"><h2 id="h-sel">Seleção enviada em ${formatarDataHora(sel.enviada_em!)}</h2>
<p>${sel.total} ${sel.total === 1 ? "foto escolhida" : "fotos escolhidas"}: ${sel.pacote} no pacote de ${g.limite_finais}${sel.extras > 0 ? html` e <strong>${sel.extras} ${sel.extras === 1 ? "extra" : "extras"}</strong>` : ""}.</p>
${sel.extras > 0 ? html`<p class="muted small">As fotos extras ficam só marcadas. O sistema não calcula nem cobra nenhum valor por elas (o financeiro vem em outra etapa).</p>` : ""}
<ol class="sel-lista" id="sel-lista">${sel.itens.map((x, i) => html`<li><span class="sel-n">${i + 1}.</span><strong>${x.nome}</strong><span class="chip${x.extra ? " chip-extra" : ""}">${x.extra ? "Extra" : "Pacote"}</span></li>`)}</ol>
<div class="actions"><a class="btn" href="/galerias/${g.id}/selecao/exportar" download>Exportar texto com os nomes dos arquivos</a></div></section>`
    : html`${alerta("info", "A cliente ainda não enviou a seleção.", html` ${sel.atuais.length === 0 ? "Ela ainda não escolheu nenhuma foto." : html`Escolhas até agora (podem mudar até o envio): ${sel.atuais.length}.`}`)}
${sel.atuais.length > 0 ? html`<section class="card" aria-labelledby="h-atuais"><h2 id="h-atuais">Escolhas até agora</h2><ol class="sel-lista">${sel.atuais.map((x, i) => html`<li><span class="sel-n">${i + 1}.</span><strong>${x.nome}</strong></li>`)}</ol></section>` : ""}`}`,
  });
}

function paginaAcessos(s: SessaoAtiva, g: Galeria, r: ResumoAcessos, lt: LinhaDoTempo): string {
  return pagina({
    titulo: `Acessos: ${g.titulo}`, estudio: s.estudioNome, ativo: "galerias", voltar: { rotulo: "Galeria", href: `/galerias/${g.id}` },
    conteudo: html`<h1>Acessos da galeria</h1>
<p class="muted">${g.titulo} · ${g.cliente_nome}</p>
${alertaDeAparelhos(g, r)}
<section class="card" aria-labelledby="h-ap"><h2 id="h-ap">Aparelhos</h2>
<p id="resumo-aparelhos"><strong>${r.aparelhos.length}</strong> ${r.aparelhos.length === 1 ? "aparelho distinto abriu" : "aparelhos distintos abriram"} o link atual (${resumoDeTipos(r)}). Alerta acima de ${r.limiar}.
${r.codigosErrados > 0 ? html` Códigos incorretos digitados: ${r.codigosErrados}.` : ""}</p>
${r.aparelhos.length === 0 ? "" : html`<ul class="list">${r.aparelhos.map((a) => html`<li class="row"><span><strong>Aparelho ${a.numero}</strong> · ${ROTULO_TIPO_APARELHO[a.tipo_aparelho] ?? a.tipo_aparelho}<br><span class="muted small">Primeiro acesso ${formatarDataHora(a.primeiro)} · último ${formatarDataHora(a.ultimo)} · ${a.eventos} ${a.eventos === 1 ? "registro" : "registros"}</span></span></li>`)}</ul>`}
<p class="muted small">O aparelho é um identificador aleatório guardado num cookie da cliente. Não há IP, nome nem dado pessoal. Se a cliente limpar o navegador, o mesmo aparelho pode aparecer como um novo.</p></section>
<section class="card" aria-labelledby="h-lt"><h2 id="h-lt">Linha do tempo</h2>
<p class="muted small">Em ordem, do mais antigo ao mais novo. ${lt.total > lt.eventos.length ? `Mostrando os últimos ${LIMITE_LINHA_DO_TEMPO} de ${lt.total} registros.` : `${lt.total} ${lt.total === 1 ? "registro" : "registros"}.`} O registro não pode ser editado nem apagado.</p>
${lt.eventos.length === 0 ? html`<p class="muted">Nada foi registrado ainda.</p>` : html`<ol class="linha-tempo" id="linha-tempo">${lt.eventos.map((e) => html`<li><time datetime="${new Date(e.criado_em).toISOString()}">${formatarDataHora(e.criado_em)}</time><span>${TIPOS_ACESSO_ROTULO[e.tipo] ?? e.tipo}${e.foto_ordem !== null ? html` (foto ${e.foto_ordem}: ${e.foto_nome})` : ""} · Aparelho ${e.aparelho} (${ROTULO_TIPO_APARELHO[e.tipo_aparelho] ?? e.tipo_aparelho})</span></li>`)}</ol>`}
</section>`,
  });
}

function paginaProtecao(s: SessaoAtiva, g: Galeria, r: ResumoAcessos, links: LinkResumo[], p: { sessaoDias: number; linkDias: number }): string {
  const ativo = links.find((l) => l.ativo);
  const item = (ligado: boolean, titulo: string, texto: HtmlSeguro | string) => html`<li><span class="chip ${ligado ? "st-confirmado" : "st-faltou"}"><span aria-hidden="true">${ligado ? "✓" : "✕"}</span> ${ligado ? "Ativo" : "Desligado"}</span> <strong>${titulo}.</strong> ${texto}</li>`;
  return pagina({
    titulo: `Proteção: ${g.titulo}`, estudio: s.estudioNome, ativo: "galerias", voltar: { rotulo: "Galeria", href: `/galerias/${g.id}` },
    conteudo: html`<h1>Proteção desta galeria</h1>
<p class="muted">${g.titulo} · ${g.cliente_nome}</p>
${alertaDeAparelhos(g, r)}
${avisoProtecao()}
<section class="card" aria-labelledby="h-ativo"><h2 id="h-ativo">O que está ativo</h2>
<ul class="protecao-lista" id="protecao-ativos">
${item(true, "Marca d'água", html`Texto "${g.texto_marca}", intensidade ${g.intensidade_marca} de 100, sobre todas as prévias.`)}
${item(true, "Prévia reduzida", "A cliente só recebe prévia (2048 px) e miniatura. A foto em alta não é servida por esta tela.")}
${item(ativo !== undefined, "Link temporário", ativo ? `Vale até ${formatarDataHora(ativo.expira_em)} e pode ser cancelado a qualquer hora.` : "Não há link ativo agora: ninguém consegue abrir a galeria até você gerar um.")}
${item(g.exige_codigo, "Código de 6 números", g.exige_codigo ? "Enviado em mensagem separada. Depois de 5 erros seguidos o link fica bloqueado por um tempo; 3 bloqueios cancelam o link." : "A galeria abre só com o link. Ligue o código em Editar configuração.")}
${item(true, "Sessão por aparelho", `Cada aparelho abre uma sessão própria, que vence depois de ${p.sessaoDias} dias sem uso. Um link aceita no máximo 10 aparelhos ao mesmo tempo.`)}
${item(true, "Alerta de aparelhos", `Aviso aqui na galeria quando o link passa de ${r.limiar} aparelhos distintos (hoje: ${r.aparelhos.length}). Ele vem antes do limite de 10 aparelhos.`)}
${item(true, "Registro de acessos", "Fica guardado sem IP e não pode ser editado nem apagado por esta tela nem pelos acessos ao banco que a aplicação usa. Quem administra o banco diretamente, fora da aplicação, não está coberto por esta garantia.")}
${item(true, "Arquivos com prazo", "Os links das fotos duram poucos minutos. Nesta fase local, só abrem no aparelho que os pediu; isso será reavaliado na versão em nuvem, e não impede que alguém repasse a imagem depois de baixada ou fotografada.")}
${item(true, "Seleção travada", "Depois que a cliente envia a seleção, as escolhas não mudam mais.")}
${item(true, "Botão direito e arrastar desligados", "É só um incômodo: não impede que alguém salve a imagem de outro jeito.")}
</ul>
<div class="actions"><a class="btn btn-secondary" href="/galerias/${g.id}/acessos">Ver os acessos</a><a class="btn btn-secondary" href="/galerias/${g.id}">Voltar para a galeria</a></div></section>
<section class="card" aria-labelledby="h-nao"><h2 id="h-nao">O que a proteção não faz</h2>
<p>Texto pronto para você copiar e mandar à cliente ou guardar no contrato.</p>
<div class="field"><label for="protecao-texto">Texto para copiar</label>
<textarea class="protecao-texto" id="protecao-texto" readonly rows="12">${TEXTO_O_QUE_NAO_FAZ}</textarea></div>
<div class="actions"><button type="button" class="btn" data-copiar="protecao-texto" hidden>Copiar texto</button></div>
<p id="protecao-texto-estado" class="muted small" role="status"></p></section>
<script src="/assets/copiar.js" defer></script>`,
  });
}

function descricaoLink(l: LinkResumo): string {
  if (l.revogado_em) return `Link cancelado em ${formatarDataHora(l.revogado_em)}.`;
  if (new Date(l.expira_em).getTime() <= Date.now()) return `Link vencido em ${formatarDataHora(l.expira_em)}.`;
  const bloq = l.bloqueado_ate && new Date(l.bloqueado_ate).getTime() > Date.now() ? ` Bloqueado por tentativas de código erradas até ${formatarDataHora(l.bloqueado_ate)}.` : "";
  return `Link ativo até ${formatarDataHora(l.expira_em)}. ${l.sessoes} ${l.sessoes === 1 ? "aparelho com acesso" : "aparelhos com acesso"}.${bloq}`;
}

/** Bloco da ficha: estado do link e botoes (gerar, gerar novo, cancelar). O link em si NUNCA e mostrado aqui: o banco so guarda o resumo. */
function blocoLinkCliente(g: Galeria, links: LinkResumo[]): HtmlSeguro {
  const ativo = links.find((l) => l.ativo);
  return html`<section class="card" aria-labelledby="h-link"><h2 id="h-link">Link da cliente</h2>
<p class="muted">${ativo ? descricaoLink(ativo) : links.length > 0 ? descricaoLink(links[0]) : "Nenhum link gerado ainda."}</p>
<p class="muted small">O link e o código (${g.exige_codigo ? "ligado para esta galeria" : "desligado para esta galeria"}) são mostrados só uma vez, na hora de gerar. Gerar um novo link cancela o anterior.</p>
<div class="actions"><form method="post" action="/galerias/${g.id}/link"><button class="btn" type="submit">${ativo ? "Gerar novo link (cancela o atual)" : "Gerar link para a cliente"}</button></form>
${ativo ? html`<form method="post" action="/galerias/${g.id}/link/revogar"><button class="btn btn-danger" type="submit">Cancelar o link</button></form>` : ""}</div>
</section>`;
}

function paginaLinkGerado(s: SessaoAtiva, g: Galeria, r: Extract<ResultadoGerarLink, { tipo: "ok" }>, url: string, m: ReturnType<typeof mensagensDoLink>): string {
  const botaoWa = (wa: string | null, rotulo: string) => wa
    ? html`<a class="btn" href="${hrefSeguro(wa)}" target="_blank" rel="noopener noreferrer">${rotulo}</a>`
    : html`<p class="muted">Não foi possível montar o WhatsApp: confira o número da cliente na ficha dela.</p>`;
  return pagina({
    titulo: "Link da galeria", estudio: s.estudioNome, ativo: "galerias", voltar: { rotulo: "Galeria", href: `/galerias/${g.id}` },
    conteudo: html`<h1>Link e código da galeria</h1>
${alerta("warn", "Copie ou envie agora.", html` Por segurança, o sistema não guarda o link completo e não consegue mostrá-lo de novo. Se perder, gere um novo link (o anterior deixa de valer).`)}
<section class="card" aria-labelledby="h-l1"><h2 id="h-l1">${r.codigo ? "1. Mensagem com o link" : "Mensagem com o link"}</h2>
<div class="field"><label for="link-url">Link da galeria</label><input type="text" id="link-url" readonly value="${url}"></div>
<p class="muted small">Vale até ${formatarDataHora(r.expiraEm)}. A cliente vê um botão para abrir; as fotos só aparecem depois de ela tocar nele.</p>
${botaoWa(m.link.wa, "Enviar o link pelo WhatsApp")}</section>
${r.codigo ? html`<section class="card" aria-labelledby="h-l2"><h2 id="h-l2">2. Mensagem com o código</h2>
<p>Código de 6 números: <strong id="link-codigo">${r.codigo}</strong></p>
<p class="muted small">Envie em uma mensagem SEPARADA, depois do link. Depois de 5 erros seguidos o link fica bloqueado por um tempo.</p>
${botaoWa(m.codigo?.wa ?? null, "Enviar o código pelo WhatsApp")}</section>` : ""}
<p class="muted small">O sistema não envia nada sozinho: o WhatsApp abre com a mensagem pronta e você toca em enviar.</p>
<div class="actions"><a class="btn btn-secondary" href="/galerias/${g.id}">Voltar para a galeria</a></div>`,
  });
}

function paginaVer(s: SessaoAtiva, g: Galeria, fotos: { id: string; previa: string; nome: string }[], publicada: boolean): string {
  return pagina({
    titulo: `Ver como a cliente: ${g.titulo}`,
    estudio: s.estudioNome,
    ativo: "galerias",
    voltar: { rotulo: "Galeria", href: `/galerias/${g.id}` },
    conteudo: html`<h1>Ver como a cliente</h1>
<div class="alert alert-info" role="note">${icone("info")}<div class="alert-texto"><strong>Só você vê esta tela</strong>É a visão da cliente: apenas as prévias com marca d'água, em tamanho de celular. A foto em alta não aparece aqui. Você está usando a sua própria sessão; nenhum link nem acesso de cliente é criado.</div></div>
${publicada ? "" : alerta("warn", "A galeria ainda não está publicada.", html` Por isso não há fotos para mostrar aqui. Volte para a galeria e publique; depois abra "Ver como a cliente" de novo para conferir as prévias e só então gere o link para a cliente.`)}
<div class="celular" id="ver" data-api="/galerias/${g.id}/ver/fotos" data-publicada="${publicada ? "1" : "0"}">
<div class="celular-tela"><p class="celular-titulo">${g.titulo}</p>
<ul class="ver-grade" id="ver-grade">${publicada ? fotos.map((f, i) => html`<li><img src="${f.previa}" alt="Foto ${i + 1} de ${fotos.length}, com marca d'água" loading="lazy" decoding="async"></li>`) : ""}</ul>
<p id="ver-aviso" class="muted" role="status"${publicada ? html` hidden` : ""}>${publicada ? "" : "Esta galeria não está publicada. A cliente não a vê. Publique a galeria e volte aqui para conferir."}</p></div></div>
<script src="/assets/ver.js" defer></script>`,
  });
}

export async function rotaGalerias(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const m = casar("galerias", url.pathname);
  if (!m) return null;
  const banco = config.banco;
  if (!banco) return null;
  const post = request.method === "POST";
  if (request.method !== "GET" && request.method !== "HEAD" && !post) return textoSimples(405, "Metodo nao permitido.");
  if (post && !origemConfere(request, config.porta)) return textoSimples(403, "Origem nao permitida.");
  const g0 = await exigirSessao(request, config);
  if ("resposta" in g0) return g0.resposta;
  const s = g0.sessao; // o estudio vem SEMPRE da sessao
  const [, alvo, sufixo] = m;
  const naoEncontrado = () => htmlResp(pagina({ titulo: "Não encontrado", estudio: s.estudioNome, ativo: "galerias", conteudo: html`<h1>${MSG.naoEncontrado}</h1><p><a href="/galerias">Voltar</a></p>` }), 404);
  const cotaDe = async () => { const c = await banco.comEstudio(s.estudioId, (tx) => lerCota(tx)); return c ? situacaoCota(c) : null; };

  if (!alvo) {
    if (post) return textoSimples(405, "Metodo nao permitido.");
    return htmlResp(listaGalerias(s, await listarGalerias(banco, s.estudioId), await cotaDe()));
  }

  if (alvo === "nova") {
    if (sufixo) return naoEncontrado();
    const formNova = post ? await lerFormulario(request) : null;
    if (post && !formNova) return textoSimples(400, "Requisicao invalida.");
    const ensaioId = (formNova ? formNova.get("ensaio") : url.searchParams.get("ensaio")) ?? "";
    if (ensaioId === "") {
      if (post) return textoSimples(400, "Requisicao invalida.");
      const livres = await ensaiosSemGaleria(banco, s.estudioId);
      return htmlResp(pagina({
        titulo: "Nova galeria", estudio: s.estudioNome, ativo: "galerias", voltar: { rotulo: "Galerias", href: "/galerias" },
        conteudo: html`<h1>Nova galeria</h1><p class="muted">Toda galeria nasce de um ensaio. Escolha o ensaio.</p>
${livres.length === 0 ? html`<section class="card"><p class="muted">Todos os ensaios já têm galeria, ou ainda não há ensaios. <a href="/ensaios/novo">Agendar um ensaio</a>.</p></section>`
    : html`<form method="get" action="/galerias/nova"><section class="card">${campoSelecao({ id: "ensaio", nome: "ensaio", rotulo: "Ensaio", opcoes: livres.map((e) => [e.id, `${e.cliente_nome} · ${formatarTipo(e.tipo)} · ${formatarData(new Date(e.inicio))}`] as const), vazio: "Escolha o ensaio" })}
<div class="actions"><button class="btn" type="submit">Continuar</button><a class="btn btn-secondary" href="/galerias">Cancelar</a></div></section></form>`}`,
      }));
    }
    const e = await obterEnsaioParaGaleria(banco, s.estudioId, ensaioId); // inexistente OU de outro estudio: mesma resposta
    if (!e) return naoEncontrado();
    const contexto = html`<p class="muted">Ensaio de <strong>${e.cliente_nome}</strong> · ${formatarTipo(e.tipo)} · ${formatarData(new Date(e.inicio))} · código #${codigoEnsaio(e.id)}</p>`;
    const padrao: EntradaGaleria = {
      titulo: `${formatarTipo(e.tipo) || "Ensaio"} - ${e.cliente_nome}`.slice(0, 120), texto_marca: textoMarcaPadrao(e.cliente_nome, e.id), intensidade: String(PADRAO_INTENSIDADE),
      limite_previas: String(PADRAO_LIMITE_PREVIAS), limite_finais: String(PADRAO_LIMITE_FINAIS), previas_dias: String(PADRAO_PREVIAS_DIAS), exige_codigo: "1",
    };
    const montar = (valores: EntradaGaleria, erros: Record<string, string>, aviso?: HtmlSeguro) => formularioGaleria(s, {
      titulo: "Nova galeria", acao: "/galerias/nova", valores, erros, voltar: { rotulo: "Galerias", href: "/galerias" }, botao: "Criar galeria",
      contexto, aviso, ocultos: html`<input type="hidden" name="ensaio" value="${e.id}">`,
    });
    const ja = (id: string) => html`<div class="alert alert-error" role="alert">${icone("erro")}<div class="alert-texto"><strong>Este ensaio já tem galeria.</strong> ${MENSAGEM_JA_EXISTE} <a href="/galerias/${id}">Abrir a galeria existente</a>.</div></div>`;
    const existente = await banco.comEstudio(s.estudioId, async (tx) => (await tx.consultar<{ id: string }>("select id from galeria where ensaio_id = $1 and estado <> 'encerrada'", [e.id]))[0] ?? null);
    if (!post) return htmlResp(montar(padrao, {}, existente ? ja(existente.id) : undefined), existente ? 409 : 200);
    const entrada = lerCampos(formNova!);
    const v = validarGaleria(entrada);
    if (!v.ok) return htmlResp(montar(entrada, v.erros), 400);
    const r = await criarGaleria(banco, s.estudioId, s.usuarioId, e.id, v.valor);
    if (r.tipo === "ja_existe") return htmlResp(montar(entrada, {}, ja(r.id)), 409);
    if (r.tipo === "cota_cheia") return htmlResp(montar(entrada, {}, alerta("error", "Espaço cheio.", html` ${r.mensagem}`)), 409);
    if (r.tipo === "ensaio_inexistente") return naoEncontrado();
    return redirecionar(`/galerias/${r.id}?salvo=1`);
  }

  const galeria = await obterGaleria(banco, s.estudioId, alvo);
  if (!galeria) {
    if (sufixo === "ver/fotos") return jsonErro(404, "nao_encontrada", "Galeria não encontrada.");
    return naoEncontrado(); // inexistente OU de outro estudio: mesma resposta
  }

  if (!sufixo) {
    if (post) return textoSimples(405, "Metodo nao permitido.");
    return htmlResp(await montarFicha(request, config, s, galeria, { salvo: url.searchParams.get("salvo") === "1", linkCancelado: url.searchParams.get("link") === "cancelado" }));
  }

  if (sufixo === "editar") {
    const voltar = { rotulo: "Galeria", href: `/galerias/${galeria.id}` };
    if (galeria.estado === "encerrada") return htmlResp(formularioGaleria(s, { titulo: "Editar galeria", acao: `/galerias/${galeria.id}/editar`, valores: entradaDe(galeria), erros: {}, voltar, botao: "Salvar", aviso: alerta("error", "Galeria encerrada.", html` Uma galeria encerrada não pode ser editada.`) }), 409);
    if (!post) return htmlResp(formularioGaleria(s, { titulo: "Editar galeria", acao: `/galerias/${galeria.id}/editar`, valores: entradaDe(galeria), erros: {}, voltar, botao: "Salvar configuração" }));
    const f = await lerFormulario(request);
    if (!f) return textoSimples(400, "Requisicao invalida.");
    const entrada = lerCampos(f);
    const v = validarGaleria(entrada);
    const refazer = (erros: Record<string, string>) => htmlResp(formularioGaleria(s, { titulo: "Editar galeria", acao: `/galerias/${galeria.id}/editar`, valores: entrada, erros, voltar, botao: "Salvar configuração" }), 400);
    if (!v.ok) return refazer(v.erros);
    const r = await editarGaleria(banco, s.estudioId, s.usuarioId, galeria.id, v.valor);
    if (r.tipo === "nao_encontrada") return naoEncontrado();
    if (r.tipo === "encerrada") return textoSimples(409, "Galeria encerrada.");
    if (r.tipo === "erro") return refazer(r.erros);
    return redirecionar(`/galerias/${galeria.id}?salvo=1${r.linksRevogados > 0 ? "&link=cancelado" : ""}`);
  }

  if (sufixo === "publicar" || sufixo === "despublicar") {
    if (!post) return textoSimples(405, "Metodo nao permitido.");
    if (sufixo === "despublicar") {
      const r = await despublicarGaleria(banco, s.estudioId, s.usuarioId, galeria.id);
      if (r.tipo === "nao_encontrada") return naoEncontrado();
      if (r.tipo === "estado_invalido") return textoSimples(409, "So uma galeria publicada pode ser despublicada.");
      return redirecionar(`/galerias/${galeria.id}?salvo=1`);
    }
    const f = await lerFormulario(request);
    if (!f) return textoSimples(400, "Requisicao invalida.");
    const nome = (f.get("confirmar_nome") ?? "").slice(0, 200);
    const r = await publicarGaleria(banco, s.estudioId, s.usuarioId, galeria.id, nome);
    if (r.tipo === "nao_encontrada") return naoEncontrado();
    if (r.tipo === "estado_invalido") return textoSimples(409, "Esta galeria nao pode ser publicada neste estado.");
    if (r.tipo === "sem_foto") return htmlResp(await montarFicha(request, config, s, galeria, { erroPublicar: "Envie pelo menos uma foto pronta antes de publicar.", nomeDigitado: nome }), 409);
    if (r.tipo === "nome_nao_confere") return htmlResp(await montarFicha(request, config, s, galeria, { erroPublicar: "O nome digitado não confere com o da cliente. Digite exatamente o nome mostrado acima para confirmar.", nomeDigitado: nome }), 400);
    return redirecionar(`/galerias/${galeria.id}?salvo=1`);
  }

  // ---- G12: entrega em alta (pagina, marcar, liberar, prorrogar) e G13: excluir a galeria ----
  if (sufixo === "entrega" || sufixo === "entrega/marcar" || sufixo === "entrega/liberar" || sufixo === "entrega/prorrogar") {
    const mostrar = async (m: MensagensEntrega, status = 200) => htmlResp(await montarEntrega(request, config, s, galeria, m), status);
    if (sufixo === "entrega") {
      if (post) return textoSimples(405, "Metodo nao permitido.");
      const OK: Record<string, string> = { liberada: "Entrega liberada. A cliente já pode baixar as fotos marcadas.", prorrogada: "Prazo prorrogado.", marcada: "Marcação salva.", "foto-excluida": "Foto excluída. O espaço foi devolvido." };
      const ERRO: Record<string, string> = { "foto-sem-confirmacao": "A foto NÃO foi excluída: marque a confirmação antes.", "foto-ja-excluida": "Esta foto já tinha sido excluída." };
      const pega = (t: Record<string, string>, k: string | null) => (k !== null && Object.hasOwn(t, k) ? t[k] : undefined); // chave da URL nunca alcanca o prototipo
      return mostrar({ ok: pega(OK, url.searchParams.get("ok")), erro: pega(ERRO, url.searchParams.get("erro")) });
    }
    if (!post) return textoSimples(405, "Metodo nao permitido.");
    const f = await lerFormulario(request);
    if (!f) return textoSimples(400, "Requisicao invalida.");
    if (sufixo === "entrega/marcar") {
      const selecao = f.get("acao") === "selecao";
      const r = await marcarEntrega(banco, s.estudioId, s.usuarioId, galeria.id, selecao ? "selecao" : "manual", f.getAll("foto").slice(0, 2000));
      if (r.tipo === "nao_encontrada") return naoEncontrado();
      if (r.tipo === "encerrada") return mostrar({ erro: "Esta galeria está encerrada." }, 409);
      return redirecionar(`/galerias/${galeria.id}/entrega?ok=marcada`);
    }
    if (sufixo === "entrega/liberar") {
      const dias = diasValidos(f.get("dias") ?? "", PRAZO_ENTREGA_MAX_DIAS);
      if (dias === null) return mostrar({ erro: `Prazo para baixar: use um número inteiro de 1 a ${PRAZO_ENTREGA_MAX_DIAS} dias.` }, 400);
      const r = await liberarEntrega(banco, s.estudioId, s.usuarioId, galeria.id, { pagamentoConferido: f.get("pagamento_conferido") === "1", dias });
      if (r.tipo === "nao_encontrada") return naoEncontrado();
      if (r.tipo === "sem_confirmacao") return mostrar({ erro: "Para liberar, marque a confirmação de que o pagamento foi conferido." }, 400);
      if (r.tipo === "dias_invalidos") return mostrar({ erro: "Prazo para baixar inválido." }, 400);
      if (r.tipo === "nao_publicada") return mostrar({ erro: "Publique a galeria antes de liberar a entrega." }, 409);
      if (r.tipo === "ja_liberada") return mostrar({ erro: "A entrega já foi liberada. Para dar mais tempo, use Prorrogar o prazo." }, 409);
      if (r.tipo === "sem_fotos") return mostrar({ erro: "Marque pelo menos uma foto como entregue antes de liberar." }, 409);
      if (r.tipo === "alta_ausente") return mostrar({ erro: `${r.faltam} ${r.faltam === 1 ? "foto marcada não tem" : "fotos marcadas não têm"} o arquivo em alta guardado. Desmarque ou reenvie.` }, 409);
      return redirecionar(`/galerias/${galeria.id}/entrega?ok=liberada`);
    }
    const dias = diasValidos(f.get("dias") ?? "", PRORROGACAO_MAX_DIAS);
    if (dias === null) return mostrar({ erro: `Prorrogar por: use um número inteiro de 1 a ${PRORROGACAO_MAX_DIAS} dias.` }, 400);
    const r = await prorrogarEntrega(banco, s.estudioId, s.usuarioId, galeria.id, dias);
    if (r.tipo === "nao_encontrada") return naoEncontrado();
    if (r.tipo === "nao_liberada") return mostrar({ erro: "A entrega ainda não foi liberada." }, 409);
    if (r.tipo === "alta_apagada") return mostrar({ erro: "Os arquivos em alta já foram apagados pelo prazo e não dá mais para reabrir o download." }, 409);
    if (r.tipo === "dias_invalidos") return mostrar({ erro: "Número de dias inválido." }, 400);
    return redirecionar(`/galerias/${galeria.id}/entrega?ok=prorrogada`);
  }
  if (sufixo === "excluir") {
    if (!post) return textoSimples(405, "Metodo nao permitido.");
    const f = await lerFormulario(request);
    if (!f) return textoSimples(400, "Requisicao invalida.");
    const r = await excluirGaleria(banco, s.estudioId, s.usuarioId, galeria.id, (f.get("confirmar_nome") ?? "").slice(0, 200), config.arquivos?.armazenamento);
    if (r.tipo === "nao_encontrada") return naoEncontrado();
    if (r.tipo === "ja_encerrada") return textoSimples(409, "Esta galeria ja esta encerrada.");
    if (r.tipo === "nome_nao_confere") return htmlResp(await montarFicha(request, config, s, galeria, { erroExcluir: "O nome digitado não confere com o da cliente. A galeria NÃO foi excluída." }), 400);
    return redirecionar("/galerias");
  }

  if (sufixo === "link") {
    if (!post) return textoSimples(405, "Metodo nao permitido.");
    if (!config.arquivos) return textoSimples(409, "O armazenamento de fotos nao esta configurado neste servidor.");
    const r = await gerarLinkGaleria(banco, config.arquivos.chaves, s.estudioId, s.usuarioId, galeria.id, parametrosCliente(config.galeriaCliente));
    if (r.tipo === "nao_encontrada") return naoEncontrado();
    if (r.tipo === "nao_publicada") return htmlResp(await montarFicha(request, config, s, galeria, { erroPublicar: "Publique a galeria antes de gerar o link para a cliente." }), 409);
    const dados = await banco.comEstudio(s.estudioId, (tx) => dadosParaMensagemTx(tx, galeria.id));
    const base = config.urlPublica ?? `http://127.0.0.1:${config.porta}`;
    const url = `${base}/g/${r.token}`;
    const m = mensagensDoLink({ nomeCliente: dados?.cliente_nome ?? galeria.cliente_nome, whatsapp: dados?.cliente_whatsapp ?? "", link: url, codigo: r.codigo, nomeEstudio: s.estudioNome });
    return htmlResp(paginaLinkGerado(s, galeria, r, url, m));
  }
  if (sufixo === "link/revogar") {
    if (!post) return textoSimples(405, "Metodo nao permitido.");
    const r = await revogarLinkGaleria(banco, s.estudioId, s.usuarioId, galeria.id);
    if (r.tipo === "nao_encontrada") return naoEncontrado();
    if (r.tipo === "sem_link") return textoSimples(409, "Nao ha link ativo para cancelar.");
    return redirecionar(`/galerias/${galeria.id}?link=cancelado`);
  }

  if (sufixo === "selecao" || sufixo === "selecao/exportar" || sufixo === "acessos" || sufixo === "protecao") {
    if (post) return textoSimples(405, "Metodo nao permitido.");
    const cp = parametrosCliente(config.galeriaCliente);
    if (sufixo === "selecao" || sufixo === "selecao/exportar") {
      const sel = await banco.comEstudio(s.estudioId, (tx) => selecaoDaGaleriaTx(tx, galeria.id));
      if (sufixo === "selecao") return htmlResp(paginaSelecao(s, galeria, sel));
      if (!sel.enviada) return textoSimples(409, "A cliente ainda nao enviou a selecao.");
      const texto = textoDaSelecao({ titulo: galeria.titulo, limite: galeria.limite_finais, formatarDataHora }, sel);
      return new Response(texto, { status: 200, headers: {
        "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex",
        "content-disposition": `attachment; filename="selecao-${galeria.id.slice(0, 8)}.txt"`,
      } });
    }
    const dados = await banco.comEstudio(s.estudioId, async (tx) => ({
      resumo: await resumoAcessosTx(tx, galeria.id, cp.alertaAparelhos), linha: await linhaDoTempoTx(tx, galeria.id), links: await listarLinksTx(tx, galeria.id),
    }));
    if (sufixo === "acessos") return htmlResp(paginaAcessos(s, galeria, dados.resumo, dados.linha));
    return htmlResp(paginaProtecao(s, galeria, dados.resumo, dados.links, cp));
  }

  // "ver" e "ver/fotos": so GET
  if (post) return textoSimples(405, "Metodo nao permitido.");
  if (sufixo === "ver/fotos") {
    // API: reconferida a CADA chamada no banco. Despublicada (ou previas vencidas): recusa, sem listar nada.
    const lista = await prevaVisivel(request, config, s, galeria);
    if (!lista) return jsonErro(409, "galeria_nao_publicada", "Esta galeria não está publicada. A cliente não a vê. Publique a galeria e volte aqui para conferir.");
    return jsonResp(200, { galeria: { id: galeria.id, titulo: galeria.titulo, estado: galeria.estado }, fotos: lista.map((f, i) => ({ id: f.id, ordem: i + 1, nome: f.nome, miniatura: f.miniatura, previa: f.previa })) });
  }
  const lista = await prevaVisivel(request, config, s, galeria);
  return htmlResp(paginaVer(s, galeria, lista ?? [], lista !== null));
}

interface PreviaFoto { id: string; nome: string; previa: string; miniatura: string }

/** Previas que a cliente veria AGORA (galeria publicada e dentro do prazo, fotos prontas). null = a cliente nao ve nada. Nunca a alta. */
async function prevaVisivel(request: Request, config: Configuracao, s: SessaoAtiva, g0: Galeria): Promise<PreviaFoto[] | null> {
  const banco = config.banco!;
  const dados = await banco.comEstudio(s.estudioId, async (tx) => {
    const g = await obterGaleriaTx(tx, g0.id);
    if (!g || g.estado !== "publicada") return null;
    const [ok] = await tx.consultar<{ ok: boolean }>("select (previas_expira_em is not null and previas_expira_em > now()) as ok from galeria where id = $1", [g.id]);
    if (!ok?.ok) return null;
    return listarFotosTx(tx, g.id, true);
  });
  if (!dados) return null;
  const assinar = await assinadorDaFotografa(request, config, s.estudioId, g0.id, "previa");
  const saida: PreviaFoto[] = [];
  for (const f of dados) {
    if (!f.previa_id || !f.miniatura_id || !assinar) continue;
    saida.push({ id: f.id, nome: f.nome_exibicao, previa: await assinar(f.previa_id, "previa"), miniatura: await assinar(f.miniatura_id, "miniatura") });
  }
  return saida;
}

async function montarEntrega(request: Request, config: Configuracao, s: SessaoAtiva, g: Galeria, m: MensagensEntrega): Promise<string> {
  const estado = await config.banco!.comEstudio(s.estudioId, (tx) => estadoEntregaTx(tx, g.id));
  const assinar = await assinadorDaFotografa(request, config, s.estudioId, g.id, "fotografa");
  const miniaturas: Record<string, string> = {};
  if (assinar && estado) for (const f of estado.fotos) if (f.miniatura_id) miniaturas[f.id] = await assinar(f.miniatura_id, "miniatura");
  return paginaEntregaPainel(s, g, estado!, miniaturas, m);
}

async function montarFicha(request: Request, config: Configuracao, s: SessaoAtiva, g: Galeria, extras: { salvo?: boolean; linkCancelado?: boolean; erroPublicar?: string; erroExcluir?: string; nomeDigitado?: string }): Promise<string> {
  const banco = config.banco!;
  const alertaAparelhos = parametrosCliente(config.galeriaCliente).alertaAparelhos;
  const { fotos, cota, links, resumo, selecao } = await banco.comEstudio(s.estudioId, async (tx) => ({
    fotos: await listarFotosTx(tx, g.id, false), cota: await lerCota(tx), links: await listarLinksTx(tx, g.id),
    resumo: await resumoAcessosTx(tx, g.id, alertaAparelhos), selecao: await selecaoDaGaleriaTx(tx, g.id),
  }));
  const assinar = await assinadorDaFotografa(request, config, s.estudioId, g.id, "fotografa");
  const miniaturas: Record<string, string> = {};
  if (assinar) for (const f of fotos) if (f.estado === "pronta" && f.miniatura_id) miniaturas[f.id] = await assinar(f.miniatura_id, "miniatura");
  return fichaGaleria(s, g, fotos, miniaturas, {
    ...extras, links, resumo, selecao, cota: cota ? situacaoCota(cota) : null, envioDisponivel: !!config.arquivos, maxArquivo: cota?.limiteArquivo ?? 62914560,
  });
}

