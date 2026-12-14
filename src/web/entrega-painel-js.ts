// Modulo JS da tela de entrega da FOTOGRAFA (G12, TSK-0064): "Substituir a alta pela versao editada", foto a foto. Arquivo estatico declarado
// (/assets/entrega-painel.js; CSP sem inline), sem dado nenhum. Passos: 1) POST substituir-alta {bytes} reserva a cota; 2) PUT alta-nova envia o JPEG;
// 3) a troca acontece no servidor, numa transacao so (a alta antiga so deixa de valer quando a nova termina de gravar). Falhou: POST cancelar-substituicao
// devolve a reserva e a alta antiga continua valendo. Todo texto dinamico entra por textContent.
export const JS_ENTREGA_PAINEL = String.raw`// Substituir a alta (G12).
(function () {
  "use strict";
  function $(id) { return document.getElementById(id); }
  function aviso(texto, erro) {
    var a = $("subst-aviso"); if (!a) return;
    a.textContent = texto; a.className = "alert " + (erro ? "alert-error" : "alert-ok"); a.hidden = false;
  }
  function json(r) { return r.json().catch(function () { return {}; }); }
  function substituir(botao, arquivo) {
    var base = "/galerias/" + botao.dataset.galeria + "/fotos/" + botao.dataset.foto;
    if (arquivo.type !== "image/jpeg") { aviso("Escolha um arquivo JPEG (.jpg).", true); return; }
    botao.disabled = true; aviso("Reservando espaço...", false);
    fetch(base + "/substituir-alta", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ bytes: arquivo.size }) })
      .then(function (r) { return json(r).then(function (j) { if (!r.ok) throw new Error(j.mensagem || "Não foi possível reservar espaço."); }); })
      .then(function () {
        aviso("Enviando a foto editada...", false);
        return fetch(base + "/alta-nova", { method: "PUT", credentials: "same-origin", headers: { "content-type": "image/jpeg" }, body: arquivo })
          .then(function (r) { return json(r).then(function (j) { if (!r.ok) throw new Error(j.mensagem || "O envio falhou."); }); })
          .catch(function (e) {
            return fetch(base + "/cancelar-substituicao", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" }).then(function () { throw e; }, function () { throw e; });
          });
      })
      .then(function () { aviso("Alta substituída. Recarregando...", false); window.location.reload(); })
      .catch(function (e) { aviso(e.message || "Não foi possível substituir.", true); botao.disabled = false; });
  }
  Array.prototype.forEach.call(document.querySelectorAll(".subst-botao"), function (b) { b.hidden = false; }); // sem JavaScript o botao nem aparece
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!t || !t.classList || !t.classList.contains("subst-arquivo")) return;
    var f = t.files && t.files[0]; if (!f) return;
    var botao = t.closest(".subst").querySelector(".subst-botao");
    substituir(botao, f); t.value = "";
  });
  document.addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest(".subst-botao") : null;
    if (!b) return;
    b.closest(".subst").querySelector(".subst-arquivo").click();
  });
})();
`;
