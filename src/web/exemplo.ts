// Pagina de exemplo (dados ficticios) usada para teste e para a captura em 360 px.
import { html } from "./html.ts";
import { pagina, alerta, botao, campoTexto, cartao } from "./pagina.ts";
import { formatarData, formatarMoeda } from "./formatar.ts";
import { MSG } from "./mensagens.ts";

export function paginaExemplo(): string {
  const conteudo = html`<h1>Bom dia! Veja o seu dia</h1>
<div class="actions actions-topo">${botao("+ Novo ensaio", "/ensaios/novo")}${botao("+ Nova cliente", "/clientes/novo", "secondary")}</div>
${alerta("info", "Exemplo", " Esta página usa dados fictícios.")}
<div class="grid-2">
${cartao("Ensaios de hoje", html`<ul class="list"><li><a class="row" href="/ensaios/1"><span><strong>09:00</strong> Mariana Souza</span><span class="muted">Gestante · ${formatarData("2026-12-07")}</span><span class="chip st-confirmado">Confirmado</span></a></li></ul>`)}
${cartao("Dinheiro", html`<p>Sinal recebido: <strong>${formatarMoeda(123456)}</strong></p><p class="muted">${MSG.emBreve}</p>`)}
</div>
<form method="post" action="/clientes/novo">
${campoTexto({ id: "nome", nome: "nome", rotulo: "Nome da cliente", obrigatorio: true, erro: "Preencha este campo." })}
<div class="actions"><button class="btn" type="submit">Salvar</button></div>
</form>`;
  return pagina({ titulo: "Início", estudio: "Estúdio Exemplo", ativo: "inicio", dataTexto: `Segunda, ${formatarData("2026-12-07")}`, conteudo });
}
