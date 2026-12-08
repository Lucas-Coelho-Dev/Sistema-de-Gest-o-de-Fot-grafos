// Tela de configuracao do estudio (US-E1-03): nome, WhatsApp, endereco e modelos de mensagem. Sem logo/cores.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import { lerConfig, salvarConfig, validarConfig, type EntradaConfig } from "../nucleo/estudio-config.ts";
import { DESCRICAO_VARIAVEL, ROTULO_MODELO, TIPOS_MODELO, VARIAVEIS, renderizarModelo, type TipoModelo } from "../nucleo/modelos-mensagem.ts";
import { formatarWhatsapp } from "../nucleo/validacao.ts";
import { html } from "./html.ts";
import { MSG } from "./mensagens.ts";
import { alerta, campoAreaTexto, campoTexto, pagina, resumoErros } from "./pagina.ts";
import { exigirSessao, htmlResp, lerFormulario, redirecionar, textoSimples, type SessaoAtiva } from "./rotas-auth.ts";
import { origemConfere } from "./seguranca.ts";
import { seletorTema } from "./tema.ts";

/** Dados ficticios usados so na previa dos modelos. */
const EXEMPLO = { nome_cliente: "Mariana Souza", data: "07/12/2026", hora: "09:00", local: "Estúdio" } as const;

function tela(s: SessaoAtiva, v: { nome: string; whatsapp: string; endereco: string; intervalo: string; prazo: string; modelos: Record<TipoModelo, string> },erros: Record<string, string> = {}, ok = false): string {
  const previa = TIPOS_MODELO.map((t) => {
    const r = renderizarModelo(v.modelos[t], { ...EXEMPLO, nome_estudio: v.nome });
    return html`<li><strong>${ROTULO_MODELO[t]}</strong><br><span class="muted">${r.texto}</span></li>`;
  });
  const campoModelo = (t: TipoModelo) => campoAreaTexto({
    id: `modelo_${t}`, nome: `modelo_${t}`, rotulo: ROTULO_MODELO[t], valor: v.modelos[t], linhas: 4, erro: erros[`modelo_${t}`],
  });
  return pagina({
    titulo: "Configurações",
    estudio: s.estudioNome,
    ativo: "configuracoes",
    conteudo: html`<h1>Configurações do estúdio</h1>
<p class="muted">Dados básicos e textos das mensagens de WhatsApp. Logo e cores personalizadas ficam para uma fase futura.</p>
${ok ? alerta("ok", MSG.salvoComSucesso) : ""}
${resumoErros(Object.entries(erros).map(([campo, texto]) => ({ campo, texto })))}
<section class="card" id="tema" aria-labelledby="h-tema"><h2 id="h-tema">Aparência</h2>
<p class="muted">Automático segue o claro ou escuro do seu aparelho. A escolha vale só neste navegador e não muda nenhum dado do estúdio.</p>
${seletorTema()}</section>
<form method="post" action="/configuracoes" novalidate>
<section class="card"><h2>Dados do estúdio</h2>
${campoTexto({ id: "nome", nome: "nome", rotulo: "Nome do estúdio", valor: v.nome, obrigatorio: true, erro: erros.nome, autocompletar: "off" })}
${campoTexto({ id: "whatsapp", nome: "whatsapp", rotulo: "WhatsApp do estúdio", tipo: "tel", valor: v.whatsapp, erro: erros.whatsapp, dica: "Com DDD, como (11) 90000-0101.", autocompletar: "off" })}
${campoAreaTexto({ id: "endereco", nome: "endereco", rotulo: "Endereço do estúdio", valor: v.endereco, linhas: 3, erro: erros.endereco })}
</section>
<section class="card"><h2>Agenda</h2>
${campoTexto({ id: "intervalo_externo", nome: "intervalo_externo", rotulo: "Intervalo mínimo entre ensaios externos (minutos)", tipo: "number", valor: v.intervalo, erro: erros.intervalo_externo, dica: "O sistema avisa ao agendar dois ensaios externos com menos tempo que este entre eles. Padrão 60; 0 desliga o aviso.", autocompletar: "off" })}
${campoTexto({ id: "prazo_sinal", nome: "prazo_sinal", rotulo: "Prazo do sinal (dias)", tipo: "number", valor: v.prazo, erro: erros.prazo_sinal, dica: "O Início destaca ensaios que ficam em Aguardando sinal por mais dias que este prazo. Padrão 3.", autocompletar: "off" })}
</section>
<section class="card"><h2>Modelos de mensagem de WhatsApp</h2>
<p class="muted">O sistema nunca envia nada sozinho: a mensagem abre pronta no seu WhatsApp para você revisar. Escreva só texto e use estas variáveis, que são trocadas pelos dados do ensaio:</p>
<ul>${VARIAVEIS.map((x) => html`<li><code>{${x}}</code>: ${DESCRICAO_VARIAVEL[x]}</li>`)}</ul>
${TIPOS_MODELO.map(campoModelo)}
<h3>Como fica (exemplo fictício)</h3>
<ul class="list">${previa}</ul>
</section>
<div class="actions"><button class="btn" type="submit">Salvar configurações</button></div>
</form>`,
  });
}

export async function rotaConfiguracao(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  if (!casar("configuracao", url.pathname)) return null;
  const banco = config.banco;
  if (!banco) return null;
  const post = request.method === "POST";
  if (request.method !== "GET" && request.method !== "HEAD" && !post) return textoSimples(405, "Metodo nao permitido.");
  if (post && !origemConfere(request, config.porta)) return textoSimples(403, "Origem nao permitida.");
  const g = await exigirSessao(request, config);
  if ("resposta" in g) return g.resposta;
  const s = g.sessao; // o estudio vem SEMPRE da sessao
  if (!post) {
    const c = await lerConfig(banco, s.estudioId);
    return htmlResp(tela(s, { nome: c.nome, whatsapp: c.whatsapp ? formatarWhatsapp(c.whatsapp) : "", endereco: c.endereco ?? "", intervalo: String(c.intervalo_externo_min), prazo: String(c.prazo_sinal_dias), modelos: c.modelos }, {}, url.searchParams.get("salvo") === "1"));
  }
  const f = await lerFormulario(request);
  if (!f) return textoSimples(400, "Requisicao invalida.");
  const entrada: EntradaConfig = {
    nome: f.get("nome") ?? "", whatsapp: f.get("whatsapp") ?? "", endereco: f.get("endereco") ?? "",
    modelo_confirmar: f.get("modelo_confirmar") ?? "", modelo_lembrar: f.get("modelo_lembrar") ?? "",
    intervalo_externo: f.get("intervalo_externo") ?? undefined, // ausente: mantem o padrao
    prazo_sinal: f.get("prazo_sinal") ?? undefined,
  };
  const v = validarConfig(entrada);
  if (!v.ok) {
    const txt = (k: keyof EntradaConfig) => String(entrada[k]).slice(0, 2000);
    return htmlResp(tela(s, {
      nome: txt("nome"), whatsapp: txt("whatsapp"), endereco: txt("endereco"), intervalo: txt("intervalo_externo"), prazo: txt("prazo_sinal"),
      modelos: { confirmar: txt("modelo_confirmar"), lembrar: txt("modelo_lembrar") },
    }, v.erros), 400);
  }
  await salvarConfig(banco, s.estudioId, s.usuarioId, v.valor);
  return redirecionar("/configuracoes?salvo=1");
}

