/* Comparação de logos: botões "Ver como favicon desta aba". Sem recursos externos. */
(function () {
  "use strict";
  var link = document.getElementById("favicon-aba");
  var botoes = document.querySelectorAll("[data-favicon]");
  var aviso = document.getElementById("aviso-fav");
  botoes.forEach(function (b) {
    b.addEventListener("click", function () {
      botoes.forEach(function (o) { o.setAttribute("aria-pressed", "false"); });
      b.setAttribute("aria-pressed", "true");
      link.setAttribute("href", b.getAttribute("data-favicon"));
      if (aviso) aviso.textContent = "Favicon desta aba trocado para: " + b.getAttribute("data-nome") + ". Olhe a aba do navegador.";
    });
  });
})();
