// Interações de demonstração das telas de protótipo (portal e painel). Arquivo próprio (CSP sem inline). Sem dependências.
// Tudo é ação de botão ou link: nenhuma ação exige gesto de arrastar. Nada é enviado a lugar nenhum.
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // ---------- Marca d'água com o nome da cliente (texto vem de data-marca na galeria) ----------
  $$("[data-marca]").forEach(function (g) {
    var nome = g.getAttribute("data-marca"), linha = nome + "   " + nome, txt = linha + "\n" + linha + "\n" + linha;
    $$(".quadro", g).forEach(function (q) {
      if ($(".marca", q)) return;
      var m = document.createElement("div");
      m.className = "marca"; m.setAttribute("aria-hidden", "true"); m.textContent = txt;
      q.insertBefore(m, $("figcaption", q));
    });
  });

  // ---------- Galeria protegida: desliga menu do botão direito e arrastar a imagem ----------
  // Isto só DIFICULTA o salvamento casual. Não impede captura de tela, e a interface diz isso à cliente.
  $$("[data-protegida]").forEach(function (g) {
    g.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    g.addEventListener("dragstart", function (e) { e.preventDefault(); });
  });

  // ---------- Diálogos nativos: foco preso, Esc fecha ----------
  $$("[data-abrir]").forEach(function (b) {
    b.addEventListener("click", function () {
      var d = document.getElementById(b.getAttribute("data-abrir"));
      if (d && typeof d.showModal === "function") d.showModal();
    });
  });
  $$("[data-fechar]").forEach(function (b) {
    b.addEventListener("click", function () { var d = b.closest("dialog"); if (d) d.close(); });
  });
  $$("dialog").forEach(function (d) {
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
  });

  // ---------- Aviso flutuante (resultado de uma ação de exemplo) ----------
  var av = document.getElementById("aviso");
  function avisar(t) {
    if (!av) return;
    var alvo = document.getElementById("aviso-txt");
    if (alvo) alvo.textContent = t;
    av.hidden = false;
  }
  $$("[data-aviso]").forEach(function (b) {
    b.addEventListener("click", function (e) {
      if (b.tagName === "A") e.preventDefault();
      if (b.getAttribute("aria-disabled") === "true") return;
      avisar(b.getAttribute("data-aviso"));
      var d = b.closest("dialog"); if (d) d.close();
    });
  });
  $$("[data-fechar-aviso]").forEach(function (b) {
    b.addEventListener("click", function () { if (av) av.hidden = true; });
  });

  // ---------- Escolha de fotos (favoritar) com contagem, meta e botão que só libera na meta ----------
  var sel = document.getElementById("selecao");
  function atualizarSelecao() {
    if (!sel) return;
    var meta = parseInt(sel.getAttribute("data-meta"), 10);
    var n = $$(".fav[aria-pressed='true']").length;
    var t = document.getElementById("sel-texto"), p = document.getElementById("sel-prog"), d = document.getElementById("sel-dica");
    if (t) t.textContent = n + " de " + meta + (meta === 1 ? " foto escolhida" : " fotos escolhidas");
    if (p) { p.max = meta; p.value = Math.min(n, meta); }
    if (d) {
      if (n < meta) d.textContent = "Faltam " + (meta - n) + (meta - n === 1 ? " foto" : " fotos") + " para completar a escolha.";
      else if (n === meta) d.textContent = "Escolha completa. Revise e aprove para o estúdio começar a edição.";
      else d.textContent = "Você passou " + (n - meta) + (n - meta === 1 ? " foto" : " fotos") + " do pacote. Desmarque algumas ou combine fotos extras com o estúdio.";
    }
    $$("[data-exige-meta]").forEach(function (b) { b.setAttribute("aria-disabled", n === meta ? "false" : "true"); });
  }
  $$("[data-exige-meta]").forEach(function (b) {
    b.addEventListener("click", function (e) { if (b.getAttribute("aria-disabled") === "true") e.preventDefault(); });
  });
  $$(".fav[aria-pressed]").forEach(function (b) {
    b.addEventListener("click", function () {
      b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true");
      atualizarSelecao();
    });
  });
  atualizarSelecao();

  // ---------- Ampliar foto (diálogo com a mesma marca d'água) ----------
  var ver = document.getElementById("dlg-ver");
  if (ver) {
    var verFav = document.getElementById("ver-fav"), origem = null;
    $$(".ampliar").forEach(function (b) {
      b.addEventListener("click", function () {
        var q = b.closest(".quadro"), foto = $(".foto", q), grande = $(".foto", ver);
        grande.className = foto.className;
        document.getElementById("ver-titulo").textContent = "Foto " + b.getAttribute("data-n");
        var fav = $(".fav[aria-pressed]", q); origem = fav;
        if (verFav) {
          verFav.hidden = !fav;
          if (fav) verFav.setAttribute("aria-pressed", fav.getAttribute("aria-pressed"));
        }
        ver.showModal();
      });
    });
    if (verFav) verFav.addEventListener("click", function () {
      if (!origem) return;
      origem.click();
      verFav.setAttribute("aria-pressed", origem.getAttribute("aria-pressed"));
    });
  }

  // ---------- Ver a galeria no escuro ----------
  var gbtn = document.getElementById("gal-escuro"), gw = document.getElementById("galeria-wrap");
  if (gbtn && gw) {
    var escuroNativo = document.documentElement.getAttribute("data-tema") === "escuro";
    gbtn.addEventListener("click", function () {
      var on = gbtn.getAttribute("aria-pressed") === "true";
      gbtn.setAttribute("aria-pressed", on ? "false" : "true");
      gbtn.textContent = on ? "Ver no escuro" : "Ver no claro";
      if (on) gw.removeAttribute("data-tema"); else gw.setAttribute("data-tema", escuroNativo ? "claro" : "escuro");
    });
    if (escuroNativo) gbtn.hidden = true; // no painel o fundo já é escuro
  }

  // ---------- Filtros por botões (mesma ação no celular e no desktop) ----------
  function aplicarFiltro(g, v) {
    var alvo = document.getElementById(g.getAttribute("data-filtro"));
    $$("button[data-valor]", g).forEach(function (x) { x.setAttribute("aria-pressed", x.getAttribute("data-valor") === v ? "true" : "false"); });
    if (!alvo) return;
    var itens = $$("[data-estado]", alvo), vis = 0;
    itens.forEach(function (i) {
      var ok = v === "todos" || i.getAttribute("data-estado").split(" ").indexOf(v) > -1;
      i.hidden = !ok; if (ok) vis++;
    });
    var c = document.getElementById("filtro-status");
    if (c) c.textContent = "Mostrando " + vis + " de " + itens.length;
  }
  $$("[data-filtro]").forEach(function (g) {
    $$("button[data-valor]", g).forEach(function (b) {
      b.addEventListener("click", function () { aplicarFiltro(g, b.getAttribute("data-valor")); });
    });
  });

  // ---------- Notificações: marcar todas como lidas ----------
  $$("[data-ler-todas]").forEach(function (b) {
    b.addEventListener("click", function () {
      $$("[data-estado~='nao-lida']").forEach(function (i) { i.setAttribute("data-estado", "lida"); });
      $$(".chip-nova").forEach(function (c) { c.hidden = true; });
      var n = document.getElementById("nao-lidas"); if (n) n.textContent = "0 não lidas";
      var g = $("[data-filtro]"); if (g) { var ativo = $("button[aria-pressed='true']", g); if (ativo) aplicarFiltro(g, ativo.getAttribute("data-valor")); }
      avisar("Todas as notificações foram marcadas como lidas (exemplo).");
    });
  });

  // ---------- Formulários de exemplo: erro ao lado do campo e foco no primeiro erro ----------
  $$("form[data-demo]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var primeiro = null;
      $$("[required]", f).forEach(function (c) {
        var vazio = c.type === "checkbox" ? !c.checked : !c.value.trim();
        c.setAttribute("aria-invalid", vazio ? "true" : "false");
        var er = document.getElementById(c.getAttribute("data-erro"));
        if (er) er.hidden = !vazio;
        if (vazio && !primeiro) primeiro = c;
      });
      var ok = $("[data-ok]", f);
      if (ok) ok.hidden = !!primeiro;
      if (primeiro) primeiro.focus();
      else if (ok) { var base = $("[data-ok-oculta]", f); if (base) base.hidden = true; }
    });
  });
})();
