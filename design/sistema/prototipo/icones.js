// Ícones das telas de protótipo (portal e painel). Arquivo próprio (CSP sem inline), sem recurso externo.
// Insere o sprite SVG logo no início do <body>. Deve ser carregado de forma síncrona, como primeiro filho do body.
(function () {
  "use strict";
  var s = function (id, d) { return '<symbol id="i-' + id + '" viewBox="0 0 24 24">' + d + "</symbol>"; };
  var sprite = '<svg class="sprite" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">' +
    s("home", '<path d="M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6"/>') +
    s("cal", '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>') +
    s("users", '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 5a3.2 3.2 0 010 6M18 14.5c2 .7 3.5 2.6 3.5 5.5"/>') +
    s("wallet", '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>') +
    s("img", '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M3 17l5-4 4 3 3-2 6 4"/>') +
    s("set", '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>') +
    s("plus", '<path d="M12 5v14M5 12h14"/>') +
    s("search", '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>') +
    s("check", '<path d="M5 12.5l4.5 4.5L19 7.5"/>') +
    s("x", '<path d="M6 6l12 12M18 6L6 18"/>') +
    s("more", '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>') +
    s("heart", '<path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"/>') +
    s("arrow", '<path d="M5 12h14M13 6l6 6-6 6"/>') +
    s("lock", '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>') +
    s("alert", '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>') +
    s("err", '<path d="M12 3l9 9-9 9-9-9z"/><path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/>') +
    s("exit", '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>') +
    s("log", '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7"/>') +
    s("bell", '<path d="M6 17v-6a6 6 0 0112 0v6l1.5 2h-15zM10 21h4"/>') +
    s("download", '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>') +
    s("upload", '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>') +
    s("clock", '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>') +
    s("link", '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>') +
    s("eye", '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>') +
    s("chart", '<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3"/>') +
    s("user", '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c0-4 3.4-6 7.5-6s7.5 2 7.5 6"/>') +
    s("send", '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>') +
    s("info", '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>') +
    s("copy", '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>') +
    s("expand", '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>') +
    s("box", '<path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8"/>') +
    "</svg>";
  document.body.insertAdjacentHTML("afterbegin", sprite);
})();
