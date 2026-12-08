// Telas de dados sensiveis e consentimentos da cliente (US-E1-05): /clientes/{id}/saude e /clientes/{id}/consentimentos.
// Login obrigatorio, POST com checagem de origem, estudio sempre o da sessao. Nenhum dado de saude e exibido fora da ficha.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import { obterCliente } from "../nucleo/clientes.ts";
import { LIMITE_TERMO, lerConsentimentos, salvarConsentimento, validarConsentimento, type EntradaConsentimento, type EstadoConsentimento } from "../nucleo/consentimentos.ts";
import { obterSaude, salvarSaude, validarSaude, type EntradaSaude } from "../nucleo/saude.ts";
import { formatarDataHora } from "./formatar.ts";
import { html, type HtmlSeguro } from "./html.ts";
import { MSG } from "./mensagens.ts";
import { campoAreaTexto, campoTexto, pagina, resumoErros } from "./pagina.ts";
import { exigirSessao, htmlResp, lerFormulario, redirecionar, textoSimples, type SessaoAtiva } from "./rotas-auth.ts";
import { origemConfere } from "./seguranca.ts";

function telaSaude(s: SessaoAtiva, id: string, nome: string, v: EntradaSaude, erros: Record<string, string>): string {
  const val = (k: string) => (v[k] ?? "").slice(0, 2000);
  return pagina({
    titulo: "Dados de saúde",
    estudio: s.estudioNome,
    ativo: "clientes",
    voltar: { rotulo: "Ficha da cliente", href: `/clientes/${id}` },
    conteudo: html`<h1>Dados de saúde de ${nome} <span class="sens">Dado sensível</span></h1>
<p class="muted">Tudo é opcional. Peça só o que for necessário para o ensaio: são dados sensíveis protegidos pela LGPD e aparecem somente na ficha da cliente.</p>
${resumoErros(Object.entries(erros).map(([campo, texto]) => ({ campo, texto })))}
<form method="post" action="/clientes/${id}/saude" novalidate>
<section class="card">
${campoTexto({ id: "semanas", nome: "semanas", rotulo: "Semanas de gestação", valor: val("semanas"), erro: erros.semanas, dica: "Número de 1 a 45. Deixe em branco se não se aplica.", autocompletar: "off" })}
${campoTexto({ id: "parto", nome: "parto", rotulo: "Data prevista do parto", tipo: "date", valor: val("parto"), erro: erros.parto, autocompletar: "off" })}
${campoAreaTexto({ id: "obs_saude", nome: "obs_saude", rotulo: "Observações de saúde", valor: val("obs_saude"), erro: erros.obs_saude, dica: "Só o que a fotógrafa precisa saber para o ensaio (até 1000 caracteres)." })}
<div class="actions"><button class="btn" type="submit">Salvar dados de saúde</button><a class="btn btn-secondary" href="/clientes/${id}">Cancelar</a></div>
</section>
</form>`,
  });
}

function opcao(id: string, nome: string, valor: "sim" | "nao", rotulo: string, marcado: boolean): HtmlSeguro {
  return html`<div class="choice"><input id="${id}" type="radio" name="${nome}" value="${valor}"${marcado ? html` checked` : ""}><label for="${id}">${rotulo}</label></div>`;
}

function telaConsentimentos(s: SessaoAtiva, id: string, nome: string, c: EstadoConsentimento, v: EntradaConsentimento, erros: Record<string, string>): string {
  const rot = (b: boolean) => (b ? "Autorizado" : "Não autorizado");
  const hist = c.historico.length === 0
    ? html`<p class="muted">Sem registro. Enquanto não houver registro, as duas finalidades valem como "não autorizado".</p>`
    : html`<ul class="hist">${c.historico.map((h) => html`<li><strong>${formatarDataHora(h.criado_em)}</strong> · A) ${rot(h.autoriza_ensaio)} · B) ${rot(h.autoriza_imagem)}<br><span class="muted small">Termo v${h.termo_versao} · registrado por ${h.quem}</span></li>`)}</ul>`;
  return pagina({
    titulo: "Consentimentos",
    estudio: s.estudioNome,
    ativo: "clientes",
    voltar: { rotulo: "Ficha da cliente", href: `/clientes/${id}` },
    conteudo: html`<h1>Consentimentos de ${nome}</h1>
<p class="muted">Registre o que a cliente (ou responsável) autorizou. Cada alteração cria um novo registro e o histórico é mantido.</p>
${resumoErros(Object.entries(erros).map(([campo, texto]) => ({ campo, texto })))}
<form method="post" action="/clientes/${id}/consentimentos" novalidate>
<fieldset><legend>A) Realizar o ensaio e entregar as fotos</legend>
${opcao("a1", "fa", "sim", "Autorizado", v.fa === "sim")}${opcao("a2", "fa", "nao", "Não autorizado", v.fa === "nao")}
${erros.fa ? html`<span class="error-msg" id="fa">${erros.fa}</span>` : ""}</fieldset>
<fieldset><legend>B) Usar imagens em portfólio e redes sociais</legend>
${opcao("b1", "fb", "sim", "Autorizado", v.fb === "sim")}${opcao("b2", "fb", "nao", "Não autorizado (padrão até você marcar)", v.fb === "nao")}
${erros.fb ? html`<span class="error-msg" id="fb">${erros.fb}</span>` : ""}</fieldset>
<section class="card"><h2>Termo</h2>
<p class="muted">Versão vigente: <strong>v${c.termo.versao}${c.termo.provisorio ? " (provisória)" : ""}</strong>. Se você alterar o texto, ele vira uma nova versão e as anteriores ficam guardadas.</p>
${campoAreaTexto({ id: "termo", nome: "termo", rotulo: "Texto do termo (editável)", valor: (v.termo ?? "").slice(0, LIMITE_TERMO), linhas: 8, erro: erros.termo, dica: "Redação jurídica final pendente de advogado; não faz parte do aceite da E1." })}
<dl class="kv"><dt>Quem registra</dt><dd>${s.usuarioNome ?? "Usuária logada"}</dd><dt>Data do registro</dt><dd>Preenchida automaticamente ao salvar</dd></dl>
<div class="actions"><button class="btn" type="submit">Salvar consentimentos</button><a class="btn btn-secondary" href="/clientes/${id}">Cancelar</a></div>
</section></form>
<section class="card" aria-labelledby="h-hist"><h2 id="h-hist">Histórico (não pode ser apagado)</h2>${hist}</section>`,
  });
}

export async function rotaSensivel(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const m = casar("sensivel", url.pathname);
  if (!m) return null;
  const banco = config.banco;
  if (!banco) return null;
  const post = request.method === "POST";
  if (request.method !== "GET" && request.method !== "HEAD" && !post) return textoSimples(405, "Metodo nao permitido.");
  if (post && !origemConfere(request, config.porta)) return textoSimples(403, "Origem nao permitida.");
  const g = await exigirSessao(request, config);
  if ("resposta" in g) return g.resposta;
  const s = g.sessao; // o estudio vem SEMPRE da sessao
  const [, id, parte] = m;
  const cliente = await obterCliente(banco, s.estudioId, id);
  if (!cliente) return htmlResp(pagina({ titulo: "Não encontrado", estudio: s.estudioNome, ativo: "clientes", conteudo: html`<h1>${MSG.naoEncontrado}</h1><p><a href="/clientes">Voltar à lista</a></p>` }), 404);

  if (parte === "saude") {
    if (!post) {
      const d = await obterSaude(banco, s.estudioId, id);
      return htmlResp(telaSaude(s, id, cliente.nome, { semanas: d.semanas_gestacao?.toString() ?? "", parto: d.data_prevista_parto ?? "", obs_saude: d.observacoes_saude ?? "" }, {}));
    }
    const f = await lerFormulario(request);
    if (!f) return textoSimples(400, "Requisicao invalida.");
    const e: EntradaSaude = { semanas: f.get("semanas") ?? "", parto: f.get("parto") ?? "", obs_saude: f.get("obs_saude") ?? "" };
    const v = validarSaude(e);
    if (!v.ok) return htmlResp(telaSaude(s, id, cliente.nome, e, v.erros), 400);
    if (!(await salvarSaude(banco, s.estudioId, s.usuarioId, id, v.valor))) return textoSimples(404, "Nao encontrado.");
    return redirecionar(`/clientes/${id}?salvo=1`);
  }

  const estado = await lerConsentimentos(banco, s.estudioId, id);
  if (!estado) return textoSimples(404, "Nao encontrado.");
  if (!post) return htmlResp(telaConsentimentos(s, id, cliente.nome, estado, { fa: estado.ensaio ? "sim" : "nao", fb: estado.imagem ? "sim" : "nao", termo: estado.termo.texto }, {}));
  const f = await lerFormulario(request);
  if (!f) return textoSimples(400, "Requisicao invalida.");
  const e: EntradaConsentimento = { fa: f.get("fa") ?? "", fb: f.get("fb") ?? "", termo: f.get("termo") ?? "" };
  const v = validarConsentimento(e);
  if (!v.ok) return htmlResp(telaConsentimentos(s, id, cliente.nome, estado, e, v.erros), 400);
  if (!(await salvarConsentimento(banco, s.estudioId, s.usuarioId, id, v.valor))) return textoSimples(404, "Nao encontrado.");
  return redirecionar(`/clientes/${id}?salvo=1`);
}
