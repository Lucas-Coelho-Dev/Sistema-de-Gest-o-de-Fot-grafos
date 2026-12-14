// Lado da FOTOGRAFA (comEstudio, papel app_rls) para a selecao da cliente (G10) e para os acessos e a protecao da galeria (G11). Somente APIs Web.
//
// Registro de acessos: SO LEITURA aqui (a tabela acesso_galeria e so-insercao: sem UPDATE/DELETE para nenhum papel e gatilhos que recusam ate o dono).
// Nenhum IP e guardado em lugar nenhum. O "aparelho" e um identificador aleatorio gerado a partir de um cookie proprio (HttpOnly) da cliente,
// resumido junto com o link: nao identifica pessoa e muda quando a fotografa gera um link novo. Na tela os aparelhos aparecem como "Aparelho 1, 2...".
import type { ExecutorSql } from "./banco.ts";

export const TIPOS_ACESSO_ROTULO: Record<string, string> = {
  abriu_link: "Abriu o link e entrou na galeria",
  codigo_errado: "Digitou um código incorreto",
  viu_galeria: "Viu a galeria",
  abriu_foto: "Abriu uma foto",
  favoritou: "Escolheu uma foto",
  desfavoritou: "Tirou uma foto da escolha",
  enviou_selecao: "Enviou a seleção",
  baixou_alta: "Baixou uma foto final",
  print_detectado: "Print detectado (app)",
  gravacao_detectada: "Gravação de tela detectada (app)",
};
export const ROTULO_TIPO_APARELHO: Record<string, string> = { celular: "celular", tablet: "tablet", computador: "computador", desconhecido: "tipo não identificado" };

export const LIMITE_LINHA_DO_TEMPO = 300;

export interface EventoLinha {
  id: number; tipo: string; criado_em: Date | string; aparelho: number; tipo_aparelho: string; foto_nome: string | null; foto_ordem: number | null;
}
export interface AparelhoResumo { numero: number; tipo_aparelho: string; primeiro: Date | string; ultimo: Date | string; eventos: number }
export interface LinhaDoTempo { eventos: EventoLinha[]; total: number; aparelhosNaGaleria: number }

/**
 * Linha do tempo da galeria em ORDEM CRONOLOGICA (do mais antigo ao mais novo; os ultimos LIMITE_LINHA_DO_TEMPO eventos).
 * Aparelhos numerados pela ordem em que apareceram pela primeira vez na galeria ("Aparelho 1", "Aparelho 2"...).
 */
export async function linhaDoTempoTx(tx: ExecutorSql, galeriaId: string, limite = LIMITE_LINHA_DO_TEMPO): Promise<LinhaDoTempo> {
  const ordem = await tx.consultar<{ aparelho_id: string }>(
    "select aparelho_id from acesso_galeria where galeria_id = $1 group by aparelho_id order by min(id)", [galeriaId]);
  const numero = new Map(ordem.map((o, i) => [o.aparelho_id, i + 1]));
  const linhas = await tx.consultar<{ id: number | string; tipo: string; criado_em: Date | string; aparelho_id: string; tipo_aparelho: string; nome: string | null; ordem: number | null }>(
    `select a.id, a.tipo, a.criado_em, a.aparelho_id, a.tipo_aparelho, f.nome_exibicao as nome, f.ordem
       from acesso_galeria a left join foto f on f.estudio_id = a.estudio_id and f.galeria_id = a.galeria_id and f.id = a.foto_id
      where a.galeria_id = $1 order by a.id desc limit $2`, [galeriaId, limite]);
  const [t] = await tx.consultar<{ n: number | string }>("select count(*)::int as n from acesso_galeria where galeria_id = $1", [galeriaId]);
  const eventos = linhas.reverse().map((l) => ({
    id: Number(l.id), tipo: l.tipo, criado_em: l.criado_em, aparelho: numero.get(l.aparelho_id) ?? 0, tipo_aparelho: l.tipo_aparelho, foto_nome: l.nome, foto_ordem: l.ordem,
  }));
  return { eventos, total: Number(t?.n ?? 0), aparelhosNaGaleria: ordem.length };
}

export interface ResumoAcessos {
  /** Aparelhos distintos DESDE O LINK MAIS RECENTE (gerar um link novo zera a conta). Nao conta quem so errou o codigo. */
  aparelhos: AparelhoResumo[];
  porTipo: Record<string, number>;
  codigosErrados: number;
  limiar: number;
  /** true quando ha MAIS aparelhos distintos que o limiar E existe link ativo (o alerta pede Revogar ou Novo link). */
  alerta: boolean;
  linkAtivo: boolean;
  linkCriadoEm: Date | string | null;
}

/**
 * Resumo de aparelhos distintos e alerta. A conta so olha eventos a partir da criacao do link mais recente da galeria:
 * depois de "Novo link" (ou de revogar e gerar outro) os aparelhos antigos nao contam mais, porque perderam o acesso.
 */
export async function resumoAcessosTx(tx: ExecutorSql, galeriaId: string, limiar: number): Promise<ResumoAcessos> {
  const [l] = await tx.consultar<{ criado_em: Date | string | null; ativo: boolean | null }>(
    "select l.criado_em, (l.revogado_em is null and l.expira_em > now()) as ativo from galeria_link l where l.galeria_id = $1 order by l.criado_em desc, l.id limit 1", [galeriaId]);
  const desde = l?.criado_em ?? null;
  const ordem = await tx.consultar<{ aparelho_id: string }>(
    "select aparelho_id from acesso_galeria where galeria_id = $1 group by aparelho_id order by min(id)", [galeriaId]);
  const numero = new Map(ordem.map((o, i) => [o.aparelho_id, i + 1]));
  const linhas = await tx.consultar<{ aparelho_id: string; tipo_aparelho: string; primeiro: Date | string; ultimo: Date | string; eventos: number | string }>(
    `select a.aparelho_id, (array_agg(a.tipo_aparelho order by a.id desc))[1] as tipo_aparelho, min(a.criado_em) as primeiro, max(a.criado_em) as ultimo, count(*)::int as eventos
       from acesso_galeria a
      where a.galeria_id = $1 and a.tipo <> 'codigo_errado' and ($2::timestamptz is null or a.criado_em >= $2::timestamptz)
      group by a.aparelho_id order by min(a.id)`, [galeriaId, desde]);
  const [erros] = await tx.consultar<{ n: number | string }>(
    "select count(*)::int as n from acesso_galeria where galeria_id = $1 and tipo = 'codigo_errado' and ($2::timestamptz is null or criado_em >= $2::timestamptz)", [galeriaId, desde]);
  const aparelhos = linhas.map((x) => ({ numero: numero.get(x.aparelho_id) ?? 0, tipo_aparelho: x.tipo_aparelho, primeiro: x.primeiro, ultimo: x.ultimo, eventos: Number(x.eventos) }));
  const porTipo: Record<string, number> = {};
  for (const a of aparelhos) porTipo[a.tipo_aparelho] = (porTipo[a.tipo_aparelho] ?? 0) + 1;
  const linkAtivo = l?.ativo === true;
  return { aparelhos, porTipo, codigosErrados: Number(erros?.n ?? 0), limiar, alerta: linkAtivo && aparelhos.length > limiar, linkAtivo, linkCriadoEm: desde };
}

export interface ItemSelecao { foto_id: string; nome: string; ordem: number; extra: boolean }
export interface SelecaoDaGaleria {
  enviada: boolean; enviada_em: Date | string | null; total: number; itens: ItemSelecao[]; extras: number; pacote: number;
  /** Quando ainda NAO foi enviada: as escolhas de agora (em ordem das fotos), so para a fotografa acompanhar. */
  atuais: { foto_id: string; nome: string; ordem: number }[];
}

function lerLista(valor: unknown): ItemSelecao[] {
  const v = typeof valor === "string" ? (JSON.parse(valor) as unknown) : valor;
  if (!Array.isArray(v)) return [];
  return v.map((x: Record<string, unknown>, i) => ({
    foto_id: String(x.foto_id ?? ""), nome: String(x.nome ?? ""), ordem: typeof x.ordem === "number" ? x.ordem : i + 1, extra: x.extra === true,
  })).sort((a, b) => a.ordem - b.ordem);
}

/** Selecao da galeria: a lista CONGELADA no envio (ordenada pelas fotos) ou, se ainda nao enviada, as escolhas de agora. */
export async function selecaoDaGaleriaTx(tx: ExecutorSql, galeriaId: string): Promise<SelecaoDaGaleria> {
  const [e] = await tx.consultar<{ enviada_em: Date | string; total: number; lista_congelada: unknown }>(
    "select enviada_em, total, lista_congelada from selecao_envio where galeria_id = $1", [galeriaId]);
  if (e) {
    const itens = lerLista(e.lista_congelada);
    const extras = itens.filter((x) => x.extra).length;
    return { enviada: true, enviada_em: e.enviada_em, total: itens.length, itens, extras, pacote: itens.length - extras, atuais: [] };
  }
  const atuais = await tx.consultar<{ foto_id: string; nome: string; ordem: number }>(
    "select v.foto_id, f.nome_exibicao as nome, f.ordem from favorito v join foto f on f.galeria_id = v.galeria_id and f.id = v.foto_id where v.galeria_id = $1 order by f.ordem, f.id", [galeriaId]);
  return { enviada: false, enviada_em: null, total: atuais.length, itens: [], extras: 0, pacote: 0, atuais };
}

/**
 * Texto para a fotografa colar no editor de fotos: so os NOMES DOS ARQUIVOS, um por linha, primeiro o pacote e depois os extras
 * (marcados apenas como extras: nenhum valor e calculado nem cobrado; o financeiro vem em outra etapa).
 */
export function textoDaSelecao(o: { titulo: string; limite: number; formatarDataHora: (d: Date | string) => string }, s: SelecaoDaGaleria): string {
  const pacote = s.itens.filter((x) => !x.extra);
  const extras = s.itens.filter((x) => x.extra);
  const linhas = [
    `Seleção da galeria: ${o.titulo}`,
    `Enviada em: ${s.enviada_em ? o.formatarDataHora(s.enviada_em) : "ainda não enviada"}`,
    `Total: ${s.total} ${s.total === 1 ? "foto" : "fotos"} (pacote de ${o.limite}: ${pacote.length}; extras: ${extras.length})`,
    "",
    `Pacote (${pacote.length}):`,
    ...pacote.map((x) => x.nome),
  ];
  if (extras.length > 0) linhas.push("", `Extras, fora do pacote de ${o.limite} (${extras.length}):`, ...extras.map((x) => x.nome));
  return linhas.join("\n") + "\n";
}

/** Texto honesto do painel "O que a proteção não faz" (copiavel). Conferido pela varredura T3. */
export const TEXTO_O_QUE_NAO_FAZ = [
  "O que a proteção desta galeria não faz:",
  "- Em resumo, o site não impede print nem foto da tela: quem vê a foto pode registrá-la com outro aparelho.",
  "- A marca d'água, a prévia reduzida e o registro de acessos dificultam o uso indevido e deixam rastro, mas não impedem que alguém copie a imagem.",
  "- Quem tem o link e o código vê as prévias até o link ser cancelado ou vencer. Se o link for repassado, só o alerta de aparelhos e o cancelamento do link ajudam.",
  "- O bloqueio do botão direito e do arrastar é só um incômodo; qualquer pessoa consegue contornar.",
  "- A marca d'água é aplicada no navegador de quem envia as fotos; o servidor não confere se ela existe. Por isso a conferência em \"Ver como a cliente\", depois de publicar e antes de gerar o link, é importante.",
  "- O registro de acessos mostra aparelhos distintos por um identificador aleatório, não pessoas. Não guarda IP nem identifica quem está do outro lado.",
  "- Hoje só existe o site. Um aplicativo de celular é apenas uma ideia para o futuro: não há promessa de que ele consiga evitar capturas de tela, nem de quando existirá.",
].join("\n");
