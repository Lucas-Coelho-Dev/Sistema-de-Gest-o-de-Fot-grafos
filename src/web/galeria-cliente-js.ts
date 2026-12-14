// Modulo JS da galeria da CLIENTE (G09/G10, TSK-0061/TSK-0062), servido como ARQUIVO ESTATICO declarado (/assets/galeria.js; CSP sem unsafe-inline).
// A pagina /galeria e HTML gerado no servidor SEM nenhuma consulta de fotos: tudo que aparece aqui vem da API v1 (/api/v1/cliente/*, docs/api-cliente-v1.md).
// Escrito em String.raw SEM crases e SEM "${": o texto vai para o navegador exatamente como esta aqui. Todo texto dinamico entra por textContent/atributos
// (nunca por innerHTML). Servia SO previa e miniatura (a API nunca devolve a alta).
//
// Sobre o bloqueio de clique direito e de arrastar: e apenas um INCOMODO. Qualquer pessoa consegue print, foto da tela ou outro caminho.
// Por isso o aviso da pagina diz com todas as letras que o site nao impede print nem foto da tela.
export const JS_GALERIA_CLIENTE = String.raw`// Galeria da cliente (G09/G10). Usa SO a API v1.
(function () {
  "use strict";
  var API = "/api/v1/cliente/";
  var RENOVAR_APOS_MS = 240000; // os links de foto valem 300 s: renova a lista antes de vencer
  var $ = function (id) { return document.getElementById(id); };
  var estado = { fotos: [], favoritas: {}, extras: {}, total: 0, limite: 0, enviada: false, enviadaEm: null, atual: -1, linksEm: 0, renovando: null };

  function criar(tag, classe, texto) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }
  function svgCoracao() {
    var ns = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(ns, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "ico gal-coracao"); s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
    var p = document.createElementNS(ns, "path");
    p.setAttribute("d", "M12 20.5s-7.200-4.400-9.200-8.900C1.300 8.300 3.400 4.800 6.800 4.800c1.900 0 3.500 1 4.300 2.400.8-1.400 2.400-2.400 4.300-2.400 3.400 0 5.500 3.500 4 6.800-2 4.500-9.200 8.900-9.200 8.900z");
    s.appendChild(p);
    return s;
  }
  function seta(dir) {
    var ns = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(ns, "svg");
    s.setAttribute("class", "ico"); s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
    var u = document.createElementNS(ns, "use");
    u.setAttribute("href", "/assets/icones.svg#" + dir);
    s.appendChild(u);
    return s;
  }
  function plural(n, um, varios) { return n === 1 ? um : varios; }

  // ---------- API ----------
  function chamar(recurso, metodo, corpo) {
    var op = { method: metodo || "GET", credentials: "same-origin", cache: "no-store", headers: {} };
    if (op.method !== "GET") { op.headers["content-type"] = "application/json"; op.body = JSON.stringify(corpo || {}); }
    return fetch(API + recurso, op).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error((j && j.mensagem) || "Erro"); e.status = r.status; e.codigo = j && j.erro; throw e; }
        return j;
      });
    });
  }
  function evento(tipo, fotoId) {
    var c = { tipo: tipo }; if (fotoId) c.foto_id = fotoId;
    chamar("eventos", "POST", c).catch(function (e) { /* o registro e auxiliar: so avisa se a sessao caiu */ if (e && (e.status === 401 || e.codigo === "galeria_indisponivel")) falha(e); });
  }

  // ---------- mensagens humanas ----------
  var FIM = {
    link: ["Este link não está mais ativo", "Ele pode ter vencido ou ter sido cancelado pela sua fotógrafa. Peça um novo link a ela para ver as fotos de novo."],
    galeria: ["Esta galeria não está disponível agora", "A sua fotógrafa tirou a galeria do ar por enquanto, ou o prazo para ver as prévias terminou. Fale com ela para saber quando as fotos voltam."],
    erro: ["Não foi possível abrir as fotos", "Confira a sua conexão e tente de novo em instantes. Se continuar, peça um novo link à sua fotógrafa."]
  };
  function mostrarFim(tipo) {
    var m = FIM[tipo] || FIM.erro;
    $("gal-conteudo").hidden = true;
    var e = $("gal-estado"); e.textContent = "";
    var caixa = criar("div", "alert alert-warn"); caixa.setAttribute("role", "alert");
    var t = criar("div", "alert-texto"); t.appendChild(criar("strong", "", m[0])); t.appendChild(document.createTextNode(m[1]));
    caixa.appendChild(t); e.appendChild(caixa); e.hidden = false;
    var d1 = $("gal-ver"); if (d1 && d1.open) d1.close();
    var d2 = $("gal-revisar"); if (d2 && d2.open) d2.close();
  }
  function falha(err) {
    if (err && err.status === 401) return mostrarFim("link");
    if (err && err.status === 404 && err.codigo === "galeria_indisponivel") return mostrarFim("galeria");
    mostrarFim("erro");
  }
  var timerAviso = null;
  function aviso(texto, tipo) {
    var a = $("gal-aviso"); a.textContent = texto; a.className = "alert alert-" + (tipo || "info") + " gal-aviso"; a.hidden = false;
    clearTimeout(timerAviso); timerAviso = setTimeout(function () { a.hidden = true; }, 7000);
  }
  function mensagemErro(err) {
    if (err && err.status === 429) return "Muitos pedidos em pouco tempo. Espere alguns segundos e tente de novo.";
    if (err && err.codigo === "selecao_ja_enviada") return "A seleção já foi enviada. As escolhas não podem mais mudar.";
    if (err && err.codigo === "limite_de_favoritos") return err.message;
    return "Não foi possível salvar agora. Tente de novo.";
  }

  // ---------- contagem e marcas ----------
  function totalExtras() { return Object.keys(estado.extras).length; }
  function atualizarContador() {
    var t = estado.total, m = estado.limite, x = totalExtras();
    $("gal-contador").textContent = t + " de " + m + " " + plural(t, "escolhida", "escolhidas") + (x > 0 ? " (" + x + " " + plural(x, "extra", "extras") + ")" : "");
    var prog = $("gal-progresso"); prog.max = Math.max(1, m); prog.value = Math.min(t, Math.max(1, m));
    var dica = $("gal-dica");
    if (estado.enviada) dica.textContent = "Seleção enviada. As escolhas estão travadas.";
    else if (t === 0) dica.textContent = "Toque no coração das fotos que você quer. Toque na foto para ampliar.";
    else if (x > 0) dica.textContent = "As fotos além das " + m + " do pacote ficam marcadas como extras. Nada é cobrado aqui: a sua fotógrafa combina isso com você.";
    else dica.textContent = "Quando terminar, toque em Revisar e enviar.";
    var btn = $("gal-revisar-abrir"); btn.hidden = estado.enviada; btn.disabled = t === 0;
    btn.textContent = "Revisar e enviar" + (t > 0 ? " (" + t + ")" : "");
    var ok = $("gal-enviada"); ok.hidden = !estado.enviada;
    if (estado.enviada) ok.textContent = "Seleção enviada" + (estado.enviadaEm ? " em " + formatar(estado.enviadaEm) : "") + ". Obrigada! A sua fotógrafa já pode ver as fotos que você escolheu.";
  }
  function formatar(iso) {
    try { return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às"); } catch (e) { return ""; }
  }
  function numero(i) { return String(i + 1).padStart(2, "0"); }
  function rotuloFav(i, marcada) {
    var base = (marcada ? "Tirar a foto " : "Escolher a foto ") + (i + 1);
    return estado.enviada ? "Foto " + (i + 1) + (marcada ? " escolhida (seleção enviada)" : " não escolhida (seleção enviada)") : base;
  }
  function pintarFav(botao, i) {
    var id = estado.fotos[i].id, marcada = !!estado.favoritas[id];
    botao.setAttribute("aria-pressed", marcada ? "true" : "false");
    botao.setAttribute("aria-label", rotuloFav(i, marcada));
    botao.disabled = estado.enviada;
    var sp = botao.querySelector(".gal-fav-txt"); if (sp) sp.textContent = estado.enviada ? (marcada ? "Escolhida" : "Não escolhida") : (marcada ? "Escolhida" : "Escolher");
  }
  function pintarTudo() {
    var itens = $("gal-grade").children;
    for (var i = 0; i < itens.length; i++) {
      var id = estado.fotos[i].id;
      pintarFav(itens[i].querySelector(".gal-fav"), i);
      itens[i].querySelector(".gal-extra").hidden = !estado.extras[id];
      itens[i].classList.toggle("gal-escolhida", !!estado.favoritas[id]);
    }
    atualizarContador();
    if (estado.atual >= 0) pintarVisor();
  }
  function aplicarFavoritos(lista, extras) {
    var f = {}; for (var i = 0; i < lista.length; i++) f[lista[i]] = true;
    var x = {}; for (var j = 0; j < extras.length; j++) x[extras[j]] = true;
    estado.favoritas = f; estado.extras = x; estado.total = lista.length;
  }

  // ---------- grade ----------
  function montarGrade() {
    var g = $("gal-grade"); g.textContent = "";
    var n = estado.fotos.length;
    estado.fotos.forEach(function (f, i) {
      var li = criar("li", "gal-item");
      var abrir = criar("button", "gal-abrir"); abrir.type = "button"; abrir.setAttribute("aria-label", "Ampliar a foto " + (i + 1) + " de " + n);
      var img = document.createElement("img");
      img.src = f.miniatura; img.alt = "Foto " + (i + 1) + " de " + n + ", com marca d'água"; img.width = f.largura; img.height = f.altura; img.loading = "lazy"; img.decoding = "async"; img.draggable = false;
      img.addEventListener("error", function () { if (Date.now() - estado.linksEm > 20000) renovarLinks(); }); // so renova links velhos: imagem quebrada de verdade nao pode virar laco de pedidos
      abrir.appendChild(img);
      abrir.addEventListener("click", function () { abrirVisor(i); });
      var num = criar("span", "gal-num", numero(i)); num.setAttribute("aria-hidden", "true");
      var fav = criar("button", "gal-fav"); fav.type = "button"; fav.appendChild(svgCoracao()); fav.appendChild(criar("span", "gal-fav-txt sr-only"));
      fav.addEventListener("click", function () { alternar(i); });
      var extra = criar("span", "gal-extra", "Extra"); extra.hidden = true;
      li.appendChild(abrir); li.appendChild(num); li.appendChild(extra); li.appendChild(fav);
      g.appendChild(li);
    });
    pintarTudo();
  }

  function alternar(i) {
    if (estado.enviada) { aviso("A seleção já foi enviada. As escolhas não podem mais mudar.", "info"); return; }
    var id = estado.fotos[i].id, quer = !estado.favoritas[id];
    chamar("favoritos", "POST", { foto_id: id, favorita: quer }).then(function (r) {
      var f = {}; Object.keys(estado.favoritas).forEach(function (k) { f[k] = true; });
      if (r.favorita) f[id] = true; else delete f[id];
      var x = {}; (r.extras || []).forEach(function (k) { x[k] = true; });
      estado.favoritas = f; estado.extras = x; estado.total = r.total; estado.limite = r.limite;
      pintarTudo();
      var anuncio = r.favorita ? "Foto " + (i + 1) + " escolhida. " : "Foto " + (i + 1) + " retirada. ";
      $("gal-anuncio").textContent = anuncio + r.total + " de " + r.limite + ".";
    }).catch(function (e) {
      if (e.status === 401 || (e.status === 404 && e.codigo === "galeria_indisponivel")) return falha(e);
      if (e.codigo === "selecao_ja_enviada") { estado.enviada = true; pintarTudo(); }
      aviso(mensagemErro(e), "warn");
    });
  }

  // ---------- links de foto (valem 5 minutos) ----------
  function renovarLinks() {
    if (estado.renovando) return estado.renovando;
    estado.renovando = chamar("fotos").then(function (r) {
      var por = {}; r.fotos.forEach(function (f) { por[f.id] = f; });
      estado.fotos.forEach(function (f) { var n = por[f.id]; if (n) { f.miniatura = n.miniatura; f.previa = n.previa; } });
      estado.linksEm = Date.now();
      var imgs = document.querySelectorAll("#gal-grade img");
      for (var i = 0; i < imgs.length; i++) imgs[i].src = estado.fotos[i].miniatura;
      if (estado.atual >= 0) $("gal-ver-img").src = estado.fotos[estado.atual].previa;
    }).catch(falha).then(function () { estado.renovando = null; });
    return estado.renovando;
  }

  // ---------- tela cheia ----------
  function pintarVisor() {
    var i = estado.atual, f = estado.fotos[i], n = estado.fotos.length;
    var img = $("gal-ver-img"); img.src = f.previa; img.alt = "Foto " + (i + 1) + " de " + n + ", com marca d'água";
    $("gal-ver-contador").textContent = "Foto " + (i + 1) + " de " + n;
    pintarFav($("gal-ver-fav"), i);
    $("gal-ver-extra").hidden = !estado.extras[f.id];
    $("gal-ver-ant").disabled = i === 0; $("gal-ver-prox").disabled = i === n - 1;
    // pre-carrega a vizinha
    [i - 1, i + 1].forEach(function (k) { if (k >= 0 && k < n) { var p = new Image(); p.src = estado.fotos[k].previa; } });
  }
  function abrirVisor(i) {
    var d = $("gal-ver");
    var abrir = function () {
      estado.atual = i;
      if (!d.open) d.showModal();
      pintarVisor();
      evento("abriu_foto", estado.fotos[i].id);
    };
    if (Date.now() - estado.linksEm > RENOVAR_APOS_MS) renovarLinks().then(abrir); else abrir();
  }
  function ir(delta) {
    var n = estado.atual + delta;
    if (n < 0 || n >= estado.fotos.length) return;
    estado.atual = n; pintarVisor(); evento("abriu_foto", estado.fotos[n].id);
  }
  function fecharVisor() {
    var d = $("gal-ver"); if (d.open) d.close();
    var i = estado.atual; estado.atual = -1;
    var itens = $("gal-grade").children; if (i >= 0 && itens[i]) itens[i].querySelector(".gal-abrir").focus();
  }

  // ---------- revisar e enviar ----------
  function abrirRevisao() {
    var ids = estado.fotos.filter(function (f) { return estado.favoritas[f.id]; });
    var t = ids.length, m = estado.limite, x = totalExtras();
    var resumo = "Você escolheu " + t + " " + plural(t, "foto", "fotos") + ".";
    if (x > 0) resumo += " " + (t - x) + " " + plural(t - x, "faz parte", "fazem parte") + " do pacote de " + m + " e " + x + " " + plural(x, "é extra", "são extras") + ". Nada é cobrado aqui: a sua fotógrafa combina os extras com você.";
    $("gal-revisar-resumo").textContent = resumo;
    var lista = $("gal-revisar-lista"); lista.textContent = "";
    ids.forEach(function (f) {
      var i = estado.fotos.indexOf(f);
      var li = criar("li", "gal-mini");
      var img = document.createElement("img"); img.src = f.miniatura; img.alt = "Foto " + (i + 1) + " escolhida, com marca d'água"; img.width = f.largura; img.height = f.altura; img.draggable = false; img.loading = "lazy";
      li.appendChild(img); li.appendChild(criar("span", "gal-num", numero(i)));
      if (estado.extras[f.id]) li.appendChild(criar("span", "gal-extra", "Extra"));
      lista.appendChild(li);
    });
    $("gal-revisar-erro").hidden = true; $("gal-revisar-confirma").checked = false;
    $("gal-revisar").showModal();
  }
  function enviar() {
    var conf = $("gal-revisar-confirma");
    if (!conf.checked) { // confirmacao explicita antes de enviar (nada vai para a API sem ela)
      var e0 = $("gal-revisar-erro"); e0.textContent = "Marque a confirmação para enviar a seleção."; e0.hidden = false; conf.focus(); return;
    }
    var b = $("gal-revisar-enviar"); b.disabled = true;
    chamar("selecao", "POST", {}).then(function (r) {
      estado.enviada = true; estado.enviadaEm = r.selecao.enviada_em;
      $("gal-revisar").close();
      pintarTudo();
      $("gal-anuncio").textContent = "Seleção enviada.";
      var ok = $("gal-enviada"); ok.setAttribute("tabindex", "-1"); ok.focus();
    }).catch(function (e) {
      b.disabled = false;
      if (e.status === 401 || (e.status === 404 && e.codigo === "galeria_indisponivel")) return falha(e);
      if (e.codigo === "selecao_ja_enviada") { estado.enviada = true; $("gal-revisar").close(); pintarTudo(); return; }
      var m = e.codigo === "sem_favoritos" ? "Escolha pelo menos uma foto antes de enviar." : mensagemErro(e);
      var er = $("gal-revisar-erro"); er.textContent = m; er.hidden = false;
    });
  }

  // ---------- ligacoes ----------
  function ligar() {
    var ver = $("gal-ver");
    $("gal-ver-fechar").addEventListener("click", fecharVisor);
    ver.addEventListener("cancel", function () { estado.atual = -1; });
    ver.addEventListener("close", function () { estado.atual = -1; });
    $("gal-ver-ant").addEventListener("click", function () { ir(-1); });
    $("gal-ver-prox").addEventListener("click", function () { ir(1); });
    $("gal-ver-fav").addEventListener("click", function () { if (estado.atual >= 0) alternar(estado.atual); });
    ver.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") { ir(-1); e.preventDefault(); }
      else if (e.key === "ArrowRight") { ir(1); e.preventDefault(); }
    });
    // deslize: horizontal domina e passa de 50 px
    var palco = $("gal-ver-palco"), x0 = null, y0 = null;
    palco.addEventListener("pointerdown", function (e) { x0 = e.clientX; y0 = e.clientY; });
    palco.addEventListener("pointerup", function (e) {
      if (x0 === null) return;
      var dx = e.clientX - x0, dy = e.clientY - y0; x0 = null; y0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) ir(dx < 0 ? 1 : -1);
    });
    palco.addEventListener("pointercancel", function () { x0 = null; y0 = null; });
    $("gal-revisar-abrir").addEventListener("click", abrirRevisao);
    $("gal-revisar-voltar").addEventListener("click", function () { $("gal-revisar").close(); });
    $("gal-revisar-enviar").addEventListener("click", enviar);
    $("gal-escuro").addEventListener("click", function () {
      var b = $("gal-escuro"), on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", on ? "true" : "false"); $("gal-area").classList.toggle("gal-escura", on);
    });
    // Incomodo, NAO protecao: tira o menu do botao direito e o arrastar das fotos (print e foto da tela continuam possiveis).
    ["gal-area", "gal-ver", "gal-revisar"].forEach(function (id) {
      var el = $(id);
      el.addEventListener("contextmenu", function (e) { if (e.target && e.target.tagName === "IMG") e.preventDefault(); });
      el.addEventListener("dragstart", function (e) { e.preventDefault(); });
    });
  }

  function iniciar() {
    ligar();
    Promise.all([chamar("galeria"), chamar("fotos"), chamar("favoritos")]).then(function (r) {
      var g = r[0].galeria;
      document.title = g.titulo + " - Primeira Luz";
      $("gal-titulo").textContent = g.titulo;
      estado.fotos = r[1].fotos; estado.linksEm = Date.now();
      estado.limite = g.limite_favoritos; estado.enviada = g.selecao_enviada; estado.enviadaEm = g.selecao_enviada_em;
      $("gal-entrega").hidden = !g.alta_liberada; // as fotos finais tem pagina propria (/galeria/entrega)
      aplicarFavoritos(r[2].favoritos, r[2].extras || []);
      $("gal-estado").hidden = true; $("gal-conteudo").hidden = false;
      if (estado.fotos.length === 0) { $("gal-vazia").hidden = false; }
      montarGrade();
      evento("viu_galeria");
    }).catch(falha);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
`;
