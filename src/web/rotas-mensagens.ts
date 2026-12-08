// Mensagem de WhatsApp de um ensaio (US-E1-10): /ensaios/{id}/mensagem/confirmar|lembrar. Somente leitura (GET).
// Mostra o texto pronto e o botao que abre o wa.me; com variavel sem dado, avisa ANTES de abrir. Nada e enviado pelo sistema.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import { DESCRICAO_VARIAVEL, ROTULO_MODELO, type TipoModelo } from "../nucleo/modelos-mensagem.ts";
import { lerConfig } from "../nucleo/estudio-config.ts";
import { obterEnsaio } from "../nucleo/ensaios.ts";
import { montarMensagemEnsaio } from "../nucleo/whatsapp.ts";
import { html } from "./html.ts";
import { MSG } from "./mensagens.ts";
import { alerta, pagina } from "./pagina.ts";
import { exigirSessao, htmlResp, textoSimples } from "./rotas-auth.ts";
import { hrefSeguro } from "./seguranca.ts";

export async function rotaMensagens(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const m = casar("mensagens", url.pathname);
  if (!m) return null;
  const banco = config.banco;
  if (!banco) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return textoSimples(405, "Metodo nao permitido.");
  const g = await exigirSessao(request, config);
  if ("resposta" in g) return g.resposta;
  const s = g.sessao; // o estudio vem SEMPRE da sessao
  const tipo = m[2] as TipoModelo;
  const ensaio = await obterEnsaio(banco, s.estudioId, m[1]);
  if (!ensaio) return htmlResp(pagina({ titulo: "Não encontrado", estudio: s.estudioNome, ativo: "agenda", conteudo: html`<h1>${MSG.naoEncontrado}</h1><p><a href="/agenda">Voltar</a></p>` }), 404);
  const msg = montarMensagemEnsaio(tipo, ensaio, await lerConfig(banco, s.estudioId));
  const aviso = msg.faltando.length > 0
    ? alerta("warn", "Falta informação nesta mensagem.", html` Estas variáveis estão sem dado e aparecem como estão no texto: ${msg.faltando.map((v) => `{${v}} (${DESCRICAO_VARIAVEL[v]})`).join(", ")}. Complete em <a href="/configuracoes">Configurações</a> ou revise o texto no WhatsApp antes de enviar.`)
    : "";
  const semNumero = msg.link === null ? alerta("error", "O WhatsApp desta cliente não parece válido.", html` Corrija o número na <a href="/clientes/${ensaio.cliente_id}/editar">ficha da cliente</a>.`) : "";
  return htmlResp(pagina({
    titulo: ROTULO_MODELO[tipo],
    estudio: s.estudioNome,
    ativo: "agenda",
    voltar: { rotulo: "Ensaio", href: `/ensaios/${ensaio.id}` },
    conteudo: html`<h1>${ROTULO_MODELO[tipo]}: ${ensaio.cliente_nome}</h1>
<p class="muted">Confira o texto abaixo. O sistema não envia nada: o WhatsApp abre com a mensagem pronta e você toca em enviar.</p>
${aviso}${semNumero}
<section class="card" aria-labelledby="h-msg"><h2 id="h-msg">Mensagem</h2><p class="preview">${msg.texto}</p>
<div class="actions">${msg.link ? html`<a class="btn" href="${hrefSeguro(msg.link)}" target="_blank" rel="noopener noreferrer">${msg.faltando.length > 0 ? "Abrir mesmo assim no WhatsApp" : "Abrir no WhatsApp"}</a>` : ""}<a class="btn btn-secondary" href="/ensaios/${ensaio.id}">Voltar ao ensaio</a></div></section>`,
  }));
}
