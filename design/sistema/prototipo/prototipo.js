// Protótipo "Câmara Escura": só interações de demonstração. Arquivo próprio (CSP sem inline). Sem dependências.
(function () {
  "use strict";

  // Ambientes: painel (escuro), portal (claro), landing (seções alternando). URL reflete o estado (?amb=...).
  var raiz = document.documentElement;
  var corTema = { painel: "#121212", portal: "#F2F2F2", landing: "#121212" };
  function agrupar() { // agrupa cada seção e seus blocos até a próxima, para a landing alternar o tema
    var main = document.getElementById("main");
    if (!main || main.querySelector(".pg")) return;
    var filhos = Array.prototype.slice.call(main.children), grupo = null;
    filhos.forEach(function (el) {
      if (el.classList.contains("secao")) {
        grupo = document.createElement("div"); grupo.className = "pg";
        main.insertBefore(grupo, el);
      }
      if (grupo) grupo.appendChild(el);
    });
  }
  function aplicar(amb) {
    if (!corTema[amb]) amb = "painel";
    raiz.setAttribute("data-amb", amb);
    raiz.setAttribute("data-tema", amb === "portal" ? "claro" : "escuro");
    document.querySelectorAll(".pg").forEach(function (g, i) {
      if (amb === "landing") g.setAttribute("data-tema", i % 2 === 0 ? "escuro" : "claro");
      else g.removeAttribute("data-tema");
    });
    document.querySelectorAll("[data-amb]").forEach(function (b) {
      if (b.tagName === "BUTTON") b.setAttribute("aria-pressed", b.getAttribute("data-amb") === amb ? "true" : "false");
    });
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", corTema[amb]);
    var gw = document.getElementById("galeria-wrap");
    if (gw) { gw.removeAttribute("data-tema"); var gb = document.getElementById("gal-escuro"); if (gb) gb.setAttribute("aria-pressed", "false"); }
    try { history.replaceState(null, "", amb === "painel" ? location.pathname : "?amb=" + amb); } catch (e) { /* file:// restrito */ }
  }
  agrupar();
  document.querySelectorAll("button[data-amb]").forEach(function (b) {
    b.addEventListener("click", function () { aplicar(b.getAttribute("data-amb")); });
  });
  aplicar((new URLSearchParams(location.search)).get("amb") || "painel");

  // Galeria: "ver no escuro" (preferência de quem avalia as fotos)
  var gbtn = document.getElementById("gal-escuro");
  if (gbtn) gbtn.addEventListener("click", function () {
    var gw = document.getElementById("galeria-wrap"), on = gbtn.getAttribute("aria-pressed") === "true";
    gbtn.setAttribute("aria-pressed", on ? "false" : "true");
    gbtn.textContent = on ? "Ver no escuro" : "Ver no claro";
    if (on) gw.removeAttribute("data-tema"); else gw.setAttribute("data-tema", "escuro");
  });

  // Folhas e modais:<dialog> nativo (foco preso, Esc fecha). Botões são <button>, nunca <div>.
  document.querySelectorAll("[data-abrir]").forEach(function (b) {
    b.addEventListener("click", function () {
      var d = document.getElementById(b.getAttribute("data-abrir"));
      if (d && typeof d.showModal === "function") d.showModal();
    });
  });
  document.querySelectorAll("[data-fechar]").forEach(function (b) {
    b.addEventListener("click", function () {
      var d = b.closest("dialog");
      if (d) d.close();
    });
  });
  document.querySelectorAll("dialog").forEach(function (d) {
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); }); // clique no fundo
  });

  // Favoritar foto (alternativa por botão; não depende de gesto)
  document.querySelectorAll(".fav").forEach(function (b) {
    b.addEventListener("click", function () {
      var on = b.getAttribute("aria-pressed") === "true";
      b.setAttribute("aria-pressed", on ? "false" : "true");
      var n = document.getElementById("contagem-fav");
      if (n) {
        var total = document.querySelectorAll(".fav[aria-pressed='true']").length;
        n.textContent = total + (total === 1 ? " foto escolhida" : " fotos escolhidas");
      }
    });
  });

  // Validação de exemplo: erro ao lado do campo e foco no primeiro erro
  var f = document.getElementById("form-exemplo");
  if (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var campo = document.getElementById("f-nome");
      var msg = document.getElementById("f-nome-erro");
      var vazio = !campo.value.trim();
      campo.setAttribute("aria-invalid", vazio ? "true" : "false");
      msg.hidden = !vazio;
      var ok = document.getElementById("f-ok");
      if (ok) ok.hidden = vazio;
      if (vazio) campo.focus();
    });
  }
})();
