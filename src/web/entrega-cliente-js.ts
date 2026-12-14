// Modulo JS da pagina de entrega da CLIENTE (G12, TSK-0064), servido como arquivo estatico declarado (/assets/entrega.js; CSP sem inline).
// Usa SO a API v1: GET /api/v1/cliente/entrega (estado e fotos) e POST /api/v1/cliente/entrega (um link NOVO de download por clique).
// Escrito em String.raw SEM crases e SEM "${": o texto vai ao navegador como esta. Todo texto dinamico entra por textContent (nunca innerHTML).
// O link devolvido vale 60 s, so para esta sessao, e e aberto por um <a> temporario: a resposta e "attachment", entao a pagina nao sai do lugar.
export const JS_ENTREGA_CLIENTE = String.raw`// Entrega em alta da cliente (G12). Usa SO a API v1.
(function () {
  "use strict";
  var API = "/api/v1/cliente/entrega";
  var $ = function (id) { return document.getElementById(id); };
  var fotos = [], ocupado = false;

  function criar(tag, classe, texto) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }
  function chamar(metodo, corpo) {
    var op = { method: metodo, credentials: "same-origin", cache: "no-store", headers: {} };
    if (metodo !== "GET") { op.headers["content-type"] = "application/json"; op.body = JSON.stringify(corpo || {}); }
    return fetch(API, op).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error((j && j.mensagem) || "Erro"); e.status = r.status; e.codigo = j && j.erro; throw e; }
        return j;
      });
    });
  }
  function dataBr(iso) {
    try { return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }); } catch (e) { return ""; }
  }
  function diasRestantes(iso) { return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000)); }
  function mostrar(titulo, texto, tipo) {
    $("ent-conteudo").hidden = true;
    var e = $("ent-estado"); e.textContent = ""; e.hidden = false;
    var caixa = criar("div", "alert alert-" + (tipo || "warn")); caixa.setAttribute("role", "alert");
    var t = criar("div", "alert-texto"); t.appendChild(criar("strong", "", titulo)); t.appendChild(document.createTextNode(texto));
    caixa.appendChild(t); e.appendChild(caixa);
  }
  var timer = null;
  function aviso(texto, tipo) {
    var a = $("ent-aviso"); a.textContent = texto; a.className = "alert alert-" + (tipo || "info") + " gal-aviso"; a.hidden = false;
    clearTimeout(timer); timer = setTimeout(function () { a.hidden = true; }, 8000);
  }
  function falha(e) {
    if (e && e.status === 401) return mostrar("Este link não está mais ativo", "Ele pode ter vencido ou ter sido cancelado pela sua fotógrafa. Peça um novo link a ela.");
    if (e && e.status === 404 && e.codigo === "galeria_indisponivel") return mostrar("Esta galeria não está disponível agora", "A sua fotógrafa tirou a galeria do ar por enquanto, ou o prazo terminou. Fale com ela.");
    mostrar("Não foi possível abrir as fotos finais", "Confira a sua conexão e tente de novo em instantes.");
  }

  // Um clique = um pedido = um link novo. O download comeca por um <a> temporario (Content-Disposition: attachment).
  function baixar(foto) {
    return chamar("POST", { foto_id: foto.id }).then(function (r) {
      var a = document.createElement("a");
      a.href = r.download.link; a.rel = "noopener"; a.hidden = true;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      return true;
    });
  }
  function erroDownload(e) {
    if (e.status === 401 || (e.status === 404 && e.codigo === "galeria_indisponivel")) { falha(e); return; }
    if (e.codigo === "entrega_indisponivel") { aviso("O prazo para baixar terminou ou as fotos ainda não foram liberadas. Fale com o seu estúdio.", "warn"); return; }
    if (e.status === 429) { aviso("Muitos pedidos em pouco tempo. Espere alguns segundos e tente de novo.", "warn"); return; }
    aviso("Não foi possível baixar agora. Tente de novo.", "warn");
  }
  function um(i, botao) {
    if (ocupado) return;
    botao.disabled = true;
    baixar(fotos[i]).then(function () { aviso("Download iniciado: foto " + (i + 1) + " de " + fotos.length + ".", "ok"); }, erroDownload).then(function () { botao.disabled = false; });
  }
  function todas() {
    if (ocupado || fotos.length === 0) return;
    ocupado = true; $("ent-todas").disabled = true;
    var i = 0, feitas = 0, p = $("ent-progresso");
    (function proxima() {
      if (i >= fotos.length) { ocupado = false; $("ent-todas").disabled = false; p.textContent = feitas + " de " + fotos.length + " downloads iniciados."; return; }
      p.textContent = "Baixando " + (i + 1) + " de " + fotos.length + "...";
      var k = i++;
      baixar(fotos[k]).then(function () { feitas++; setTimeout(proxima, 900); }, function (e) { ocupado = false; $("ent-todas").disabled = false; p.textContent = feitas + " de " + fotos.length + " downloads iniciados."; erroDownload(e); });
    })();
  }

  function montar(d) {
    var e = d.entrega;
    if (!e.liberada) { mostrar("As fotos finais ainda não estão disponíveis", "Ou elas ainda não foram liberadas pelo seu estúdio, ou o prazo para baixar terminou. Fale com o seu estúdio.", "info"); return; }
    fotos = d.fotos;
    $("ent-prazo").textContent = "Baixe até " + dataBr(e.expira_em);
    var n = diasRestantes(e.expira_em);
    $("ent-dias").textContent = n <= 1 ? "Último dia para baixar." : "Faltam " + n + " dias.";
    var ul = $("ent-lista"); ul.textContent = "";
    fotos.forEach(function (f, i) {
      var li = criar("li", "ent-item");
      var img = document.createElement("img"); img.src = f.miniatura; img.alt = "Foto final " + (i + 1) + " de " + fotos.length; img.width = f.largura; img.height = f.altura; img.loading = "lazy"; img.draggable = false;
      var b = criar("button", "btn btn-secondary ent-baixar", "Baixar"); b.type = "button"; b.setAttribute("aria-label", "Baixar a foto final " + (i + 1) + " de " + fotos.length);
      b.addEventListener("click", function () { um(i, b); });
      li.appendChild(img); li.appendChild(criar("span", "ent-nome", String(i + 1).padStart(2, "0"))); li.appendChild(b); ul.appendChild(li);
    });
    $("ent-vazia").hidden = fotos.length > 0;
    $("ent-todas").disabled = fotos.length === 0;
    $("ent-estado").hidden = true; $("ent-conteudo").hidden = false;
  }
  function iniciar() {
    $("ent-todas").addEventListener("click", todas);
    chamar("GET").then(montar).catch(falha);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
`;
