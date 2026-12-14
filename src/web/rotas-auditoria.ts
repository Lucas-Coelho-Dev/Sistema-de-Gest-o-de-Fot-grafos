// Historico de acoes importantes (US-E1-11): /auditoria. Somente leitura (GET); o estudio e sempre o da sessao.
// Mostra so: data/hora (Sao Paulo), quem fez (nome do usuario do estudio), o que foi feito e um link para a ficha.
// NUNCA mostra dado de cliente nem de saude: dos detalhes, so nomes de campos e status, de listas fechadas.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import { listarAuditoria, type EventoAuditoria } from "../nucleo/auditoria.ts";
import { idValido } from "../nucleo/clientes.ts";
import { rotuloStatus } from "../nucleo/ensaios.ts";
import { formatarDataHora } from "./formatar.ts";
import { html, type HtmlSeguro } from "./html.ts";
import { pagina } from "./pagina.ts";
import { exigirSessao, htmlResp, textoSimples, type SessaoAtiva } from "./rotas-auth.ts";

export const ROTULO_ACAO: Record<string, string> = {
  login_ok: "Entrou no sistema",
  login_falha: "Tentativa de entrada com senha incorreta",
  login_bloqueado: "Acesso bloqueado após várias tentativas",
  login_recusado_bloqueio: "Entrada recusada (acesso bloqueado)",
  sessao_expirada: "Sessão encerrada por inatividade",
  logout: "Saiu do sistema",
  cliente_criado: "Cliente cadastrada",
  cliente_editado: "Cliente editada",
  cliente_arquivado: "Cliente arquivada",
  ensaio_criado: "Ensaio agendado",
  ensaio_status_alterado: "Status do ensaio alterado",
  ensaio_remarcado: "Ensaio remarcado",
  consentimento_registrado: "Consentimento registrado ou alterado",
  termo_consentimento_editado: "Texto do termo de consentimento editado",
  saude_cliente_alterada: "Dados sensíveis da cliente alterados",
  config_estudio_alterada: "Configurações do estúdio alteradas",
  galeria_criada: "Galeria criada",
  galeria_editada: "Galeria editada",
  galeria_publicada: "Galeria publicada",
  galeria_despublicada: "Galeria despublicada",
  galeria_link_gerado: "Link da galeria gerado",
  galeria_link_revogado: "Link da galeria cancelado",
  entrega_marcada: "Fotos marcadas para entrega",
  entrega_liberada: "Entrega em alta liberada",
  entrega_prorrogada: "Prazo de download prorrogado",
  alta_substituida: "Foto em alta substituída pela versão editada",
  foto_excluida: "Foto excluída",
  galeria_excluida: "Galeria excluída",
  expiracao_objeto_excluido: "Arquivo apagado pelo prazo",
  expiracao_envio_abandonado: "Envio abandonado removido (espaço devolvido)",
  expiracao_link_cancelado: "Link da galeria cancelado pelo fim do prazo",
};

/** Nomes de campo permitidos nos detalhes (lista fechada; qualquer outro valor e descartado). */
const ROTULO_CAMPO: Record<string, string> = {
  nome: "nome", whatsapp: "WhatsApp", email: "e-mail", tipo_ensaio: "tipo de ensaio", como_conheceu: "como conheceu", responsaveis: "responsáveis",
  observacoes: "observações", filhos: "filhos", endereco: "endereço", intervalo_externo: "intervalo entre ensaios externos", prazo_sinal: "prazo do sinal",
  modelo_confirmar: "modelo Confirmar", modelo_lembrar: "modelo Lembrar",
  titulo: "nome da galeria", texto_marca: "texto da marca", intensidade_marca: "intensidade da marca", limite_previas: "limite de prévias",
  limite_finais: "limite de finais", previas_dias: "prazo das prévias", exige_codigo: "código de acesso",
};
const STATUS = ["aguardando_sinal", "confirmado", "realizado", "cancelado", "faltou"];

/** Resumo seguro dos detalhes: so campos e status de listas fechadas, datas de remarcacao. Nada mais passa. */
export function resumoSeguro(e: Pick<EventoAuditoria, "acao" | "detalhes">): string {
  const d = e.detalhes ?? {};
  if (e.acao === "saude_cliente_alterada") return ""; // dado sensivel: nem os nomes dos campos
  const partes: string[] = [];
  if (Array.isArray(d.campos)) {
    const nomes = d.campos.filter((c): c is string => typeof c === "string" && Object.hasOwn(ROTULO_CAMPO, c)).map((c) => ROTULO_CAMPO[c]);
    if (nomes.length > 0) partes.push(`campos: ${nomes.join(", ")}`);
  }
  if (e.acao === "ensaio_status_alterado" && typeof d.de === "string" && typeof d.para === "string" && STATUS.includes(d.de) && STATUS.includes(d.para)) {
    partes.push(`de ${rotuloStatus(d.de)} para ${rotuloStatus(d.para)}`);
  }
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const dataIso = (v: unknown) => (typeof v === "string" && formatarDataHora(v) !== "" ? formatarDataHora(v) : "");
  if (e.acao === "entrega_liberada") {
    if (d.pagamento_conferido === true) partes.push("pagamento conferido");
    if (num(d.dias) !== null) partes.push(`prazo de ${num(d.dias)} dias`);
    if (num(d.fotos) !== null) partes.push(`${num(d.fotos)} fotos`);
    if (dataIso(d.expira_em) !== "") partes.push(`baixar até ${dataIso(d.expira_em)}`);
  }
  if (e.acao === "entrega_prorrogada") {
    if (num(d.dias) !== null) partes.push(`mais ${num(d.dias)} dias`);
    if (dataIso(d.de) !== "" && dataIso(d.para) !== "") partes.push(`de ${dataIso(d.de)} para ${dataIso(d.para)}`);
  }
  if (e.acao === "entrega_marcada" && num(d.entregues) !== null) partes.push(`${num(d.entregues)} fotos entregues`);
  if (e.acao === "expiracao_objeto_excluido") {
    const rot: Record<string, string> = { alta: "alta", previa: "prévia", miniatura: "miniatura" };
    if (typeof d.variante === "string" && Object.hasOwn(rot, d.variante)) partes.push(rot[d.variante]);
    if (d.motivo === "prazo_entrega") partes.push("fim do prazo de entrega");
    if (d.motivo === "prazo_previas") partes.push("fim do prazo das prévias");
  }
  if (e.acao === "ensaio_remarcado" && typeof d.de_inicio === "string" && typeof d.para_inicio === "string") {
    const de = formatarDataHora(d.de_inicio), para = formatarDataHora(d.para_inicio);
    if (de !== "" && para !== "") partes.push(`de ${de} para ${para}`);
  }
  return partes.join("; ");
}

function ligacao(e: EventoAuditoria): HtmlSeguro {
  if (e.entidade_id && idValido(e.entidade_id)) {
    if (e.entidade === "cliente") return html`<a href="/clientes/${e.entidade_id}">Abrir ficha da cliente</a>`;
    if (e.entidade === "ensaio") return html`<a href="/ensaios/${e.entidade_id}">Abrir ficha do ensaio</a>`;
    if (e.entidade === "galeria") return html`<a href="/galerias/${e.entidade_id}">Abrir galeria</a>`;
  }
  return html``;
}

export function telaAuditoria(s: SessaoAtiva, eventos: EventoAuditoria[], pagina_: number, temMais: boolean): string {
  const corpo: HtmlSeguro = eventos.length === 0
    ? html`<p class="muted">Nenhum registro ainda.</p>`
    : html`<ul class="list">${eventos.map((e) => {
      const r = resumoSeguro(e);
      return html`<li class="row"><span><strong>${ROTULO_ACAO[e.acao] ?? "Outra ação"}</strong>${r !== "" ? html` <span class="muted">· ${r}</span>` : ""}<br><span class="muted small">${formatarDataHora(e.criado_em)} · ${e.usuario_nome ?? "Usuário não identificado"}</span></span><span>${ligacao(e)}</span></li>`;
    })}</ul>`;
  return pagina({
    titulo: "Histórico de ações",
    estudio: s.estudioNome,
    ativo: "auditoria",
    conteudo: html`<h1>Histórico de ações</h1>
<p class="muted">Quem fez o quê no seu estúdio, do mais recente para o mais antigo. Este registro só pode ser lido: não pode ser editado nem apagado. Dados de clientes e dados de saúde não aparecem aqui.</p>
<section class="card" aria-labelledby="h-aud"><h2 id="h-aud">Registros</h2>${corpo}
<div class="actions">${pagina_ > 1 ? html`<a class="btn btn-secondary" href="/auditoria?pagina=${pagina_ - 1}">Mais recentes</a>` : ""}${temMais ? html`<a class="btn btn-secondary" href="/auditoria?pagina=${pagina_ + 1}">Mais antigos</a>` : ""}</div></section>`,
  });
}

export async function rotaAuditoria(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  if (!casar("auditoria", url.pathname)) return null;
  const banco = config.banco;
  if (!banco) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return textoSimples(405, "Metodo nao permitido."); // sem edicao pela tela
  const g = await exigirSessao(request, config);
  if ("resposta" in g) return g.resposta;
  const s = g.sessao; // o estudio vem SEMPRE da sessao; nenhum parametro o define
  const bruto = url.searchParams.get("pagina") ?? "1";
  const p = /^\d{1,4}$/.test(bruto) && Number(bruto) >= 1 ? Number(bruto) : 1;
  const { eventos, temMais } = await listarAuditoria(banco, s.estudioId, p);
  return htmlResp(telaAuditoria(s, eventos, p, temMais));
}
