// Botao "Copiar texto" do painel (G11): arquivo estatico (CSP sem inline). Copia o conteudo do elemento indicado em data-copiar para a area de transferencia.
// Sem dado nenhum: o texto ja esta na pagina. Escrito em String.raw SEM crases e SEM "${".
export const JS_COPIAR = String.raw`(function () {
  "use strict";
  function iniciar() {
    var botoes = document.querySelectorAll("[data-copiar]");
    for (var i = 0; i < botoes.length; i++) {
      botoes[i].hidden = false;
      botoes[i].addEventListener("click", function (ev) {
        var b = ev.currentTarget, alvo = document.getElementById(b.getAttribute("data-copiar"));
        if (!alvo) return;
        var texto = alvo.value !== undefined ? alvo.value : alvo.textContent;
        var fim = function (ok) { var s = document.getElementById(b.getAttribute("data-copiar") + "-estado"); if (s) s.textContent = ok ? "Texto copiado." : "Não foi possível copiar. Selecione o texto e copie."; };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(function () { fim(true); }, function () { fim(false); });
        else { try { alvo.select(); fim(document.execCommand("copy")); } catch (e) { fim(false); } }
      });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
`;
