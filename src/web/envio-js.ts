// Scripts do navegador da galeria (G05/G06), servidos como ARQUIVOS ESTATICOS declarados no registro de rotas
// (CSP sem unsafe-inline; o Worker tambem e um arquivo): /assets/envio-proc.js, /assets/envio-worker.js, /assets/envio.js, /assets/ver.js.
// Escritos em String.raw SEM crases e SEM "${": o texto vai para o navegador exatamente como esta aqui.
// Reaproveita a prova P0-B (app/provas/p0b/p0b-proc.js): decodifica, reduz, marca e recodifica no CANVAS (a recodificacao descarta
// EXIF/GPS), agora com miniatura, semente da marca por foto e teto de bytes por variante. Nada sai do navegador a nao ser os arquivos finais.

/** Processamento de uma foto (usado no Worker e, sem Worker, na pagina). Tambem exportado para teste em Node (funcoes puras). */
export const JS_ENVIO_PROC = String.raw`// Processamento de foto no navegador (G05). Script classico: roda no Worker (importScripts) ou na pagina.
(function (g) {
  "use strict";
  var LADO_PREVIA = 2048;
  var LADO_MINIATURA = 400;
  var MAX_PREVIA = 580000;     // o servidor aceita ate 600000
  var MAX_MINIATURA = 55000;   // o servidor aceita ate 60000

  // gerador pseudoaleatorio deterministico: a mesma semente (gravada no banco por foto) reproduz a mesma posicao da marca
  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Posicao da marca. A copia CENTRAL do texto sempre cobre o centro da foto: o deslocamento (dx, dy) fica dentro da caixa do texto
   * (|dx| <= tw/4, |dy| <= 0,3 * fs). Angulo, deslocamento e opacidade variam com a semente (cada foto e diferente).
   */
  function parametrosMarca(semente, largura, altura, tw, intensidade) {
    var r = mulberry32(semente);
    var angulo = -(12 + r() * 28) * Math.PI / 180;
    var fs = Math.max(14, Math.round(largura / 30));
    var dx = (r() - 0.5) * 0.5 * tw;
    var dy = (r() - 0.5) * 0.6 * fs;
    var opacidade = 0.1 + 0.4 * (Math.min(100, Math.max(1, intensidade)) / 100);
    return { angulo: angulo, fs: fs, dx: dx, dy: dy, opacidade: opacidade, passoX: tw + fs * 2, passoY: fs * 3.2 };
  }

  /** A copia central (caixa tw x fs, centrada em (dx, dy), girada pelo angulo) contem o centro da foto? */
  function marcaCobreCentro(p, tw) {
    return Math.abs(p.dx) <= tw / 2 && Math.abs(p.dy) <= p.fs / 2;
  }

  function criarCanvas(w, h) {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
    var c = g.document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }

  function paraJpeg(canvas, qualidade) {
    if (typeof canvas.convertToBlob === "function") return canvas.convertToBlob({ type: "image/jpeg", quality: qualidade });
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) { if (b) resolve(b); else reject(new Error("Não foi possível gerar o JPEG.")); }, "image/jpeg", qualidade);
    });
  }

  function desenharMarca(ctx, w, h, texto, semente, intensidade) {
    var fs0 = Math.max(14, Math.round(w / 30));
    ctx.font = "bold " + fs0 + "px sans-serif";
    var tw = ctx.measureText(texto).width;
    var p = parametrosMarca(semente, w, h, tw, intensidade);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(p.angulo);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(2, p.fs / 10);
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0,0,0," + p.opacidade + ")";
    ctx.fillStyle = "rgba(255,255,255," + p.opacidade + ")";
    var diag = Math.hypot(w, h);
    var linha = 0;
    // linha 0 passa pelo centro; as demais se afastam dele em passos de passoY; linhas alternadas ficam meio passo deslocadas
    for (var y = -Math.ceil(diag / 2 / p.passoY) * p.passoY; y <= diag / 2; y += p.passoY, linha++) {
      var meio = (Math.round(y / p.passoY) % 2 !== 0) ? p.passoX / 2 : 0;
      for (var x = -Math.ceil(diag / 2 / p.passoX) * p.passoX - p.passoX; x <= diag / 2 + p.passoX; x += p.passoX) {
        ctx.strokeText(texto, x + meio + p.dx, y + p.dy);
        ctx.fillText(texto, x + meio + p.dx, y + p.dy);
      }
    }
    ctx.restore();
    return p;
  }

  async function codificarAte(canvas, maximo, qualidades) {
    for (var i = 0; i < qualidades.length; i++) {
      var b = await paraJpeg(canvas, qualidades[i]);
      if (b.size <= maximo) return b;
    }
    return null;
  }

  function reduzir(origem, novoW, novoH) {
    var c = criarCanvas(novoW, novoH);
    var ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(origem, 0, 0, novoW, novoH);
    return c;
  }

  /**
   * buffer: bytes do JPEG original. Devolve { previa, miniatura, largura, altura, ... }: previa (lado maior <= 2048 px, <= 580 KB)
   * e miniatura (lado maior <= 400 px, <= 55 KB), ambas COM a marca e SEM metadados (recodificadas no canvas).
   */
  async function processarFoto(buffer, texto, semente, intensidade) {
    var t0 = performance.now();
    var bitmap = await createImageBitmap(new Blob([buffer], { type: "image/jpeg" }));
    var lo = bitmap.width, ao = bitmap.height;
    var escala = Math.min(1, LADO_PREVIA / Math.max(lo, ao));
    var w = Math.max(1, Math.round(lo * escala));
    var h = Math.max(1, Math.round(ao * escala));
    var canvas = criarCanvas(w, h);
    var ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    desenharMarca(ctx, w, h, texto, semente, intensidade);
    var t1 = performance.now();
    var previa = await codificarAte(canvas, MAX_PREVIA, [0.82, 0.74, 0.66, 0.58, 0.5, 0.42, 0.34]);
    var tentativas = 0;
    while (!previa && tentativas < 4) { // ainda grande: reduz o canvas (a marca vai junto) e tenta de novo
      tentativas++;
      w = Math.max(1, Math.round(w * 0.85)); h = Math.max(1, Math.round(h * 0.85));
      var menor = reduzir(canvas, w, h);
      canvas.width = 0; canvas.height = 0;
      canvas = menor;
      previa = await codificarAte(canvas, MAX_PREVIA, [0.74, 0.58, 0.42, 0.34]);
    }
    if (!previa) throw new Error("Não foi possível gerar uma prévia com menos de 0,6 MB.");
    var em = Math.min(1, LADO_MINIATURA / Math.max(w, h));
    var mw = Math.max(1, Math.round(w * em)), mh = Math.max(1, Math.round(h * em));
    var mini = reduzir(canvas, mw, mh);
    var miniatura = await codificarAte(mini, MAX_MINIATURA, [0.7, 0.6, 0.5, 0.4, 0.3, 0.2]);
    canvas.width = 0; canvas.height = 0; mini.width = 0; mini.height = 0; // libera os buffers
    if (!miniatura) throw new Error("Não foi possível gerar uma miniatura com menos de 60 KB.");
    return { previa: previa, miniatura: miniatura, largura: w, altura: h, larguraOriginal: lo, alturaOriginal: ao, processarMs: performance.now() - t0, desenharMs: t1 - t0 };
  }

  g.PrimeiraLuzEnvio = {
    processarFoto: processarFoto, parametrosMarca: parametrosMarca, marcaCobreCentro: marcaCobreCentro,
    LADO_PREVIA: LADO_PREVIA, LADO_MINIATURA: LADO_MINIATURA, MAX_PREVIA: MAX_PREVIA, MAX_MINIATURA: MAX_MINIATURA,
  };
})(typeof self !== "undefined" ? self : globalThis);
`;

export const JS_ENVIO_WORKER = String.raw`// Web Worker do envio (G05): recebe o JPEG original (transferido), devolve previa e miniatura ja marcadas.
importScripts("/assets/envio-proc.js");
self.onmessage = async function (ev) {
  var d = ev.data;
  try {
    var r = await self.PrimeiraLuzEnvio.processarFoto(d.buffer, d.texto, d.semente, d.intensidade);
    self.postMessage({ ok: true, id: d.id, resultado: r });
  } catch (e) {
    self.postMessage({ ok: false, id: d.id, erro: String(e && e.message ? e.message : e) });
  }
};
`;

/** Pagina da galeria: fila de arquivos, progresso por arquivo, reenvio so do que falhou, botao alternativo ao arrastar e soltar. */
export const JS_ENVIO = String.raw`// Envio de fotos da galeria (G05). Uma foto por vez: processa no Worker, reserva espaco, envia os 3 arquivos e conclui.
(function () {
  "use strict";
  var raiz = document.getElementById("envio");
  if (!raiz) return;
  var galeria = raiz.getAttribute("data-galeria");
  var texto = raiz.getAttribute("data-marca") || "";
  var intensidade = Number(raiz.getAttribute("data-intensidade") || "40");
  var restantes = Number(raiz.getAttribute("data-restantes") || "0");
  var maxArquivo = Number(raiz.getAttribute("data-max-arquivo") || "62914560");
  var entrada = document.getElementById("envio-arquivos");
  var botao = document.getElementById("envio-escolher");
  var soltar = document.getElementById("envio-soltar");
  var lista = document.getElementById("envio-lista");
  var resumo = document.getElementById("envio-resumo");
  var repetir = document.getElementById("envio-repetir");
  var concluir = document.getElementById("envio-atualizar");
  var itens = [];
  var rodando = false;
  var worker = null;
  var pendenteWorker = null;

  function iniciarWorker() {
    if (worker || typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return;
    try {
      worker = new Worker("/assets/envio-worker.js");
      worker.onmessage = function (ev) { if (pendenteWorker) { var p = pendenteWorker; pendenteWorker = null; p(ev.data); } };
      worker.onerror = function () { if (pendenteWorker) { var p = pendenteWorker; pendenteWorker = null; p({ ok: false, erro: "O processamento das fotos falhou neste navegador." }); } };
    } catch (e) { worker = null; }
  }

  function processar(buffer, semente) {
    if (worker) {
      return new Promise(function (resolve, reject) {
        pendenteWorker = function (r) { if (r.ok) resolve(r.resultado); else reject(new Error(r.erro)); };
        worker.postMessage({ id: 1, buffer: buffer, texto: texto, semente: semente, intensidade: intensidade }, [buffer]);
      });
    }
    if (!window.PrimeiraLuzEnvio) return Promise.reject(new Error("Este navegador não consegue preparar as fotos. Use o Chrome ou o Edge atualizados."));
    return window.PrimeiraLuzEnvio.processarFoto(buffer, texto, semente, intensidade);
  }

  function sementeAleatoria() {
    var a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] & 0x7fffffff;
  }

  function criarLinha(it) {
    var li = document.createElement("li");
    li.className = "envio-item";
    var nome = document.createElement("span");
    nome.className = "envio-nome";
    nome.textContent = it.file.name;
    var barra = document.createElement("progress");
    barra.max = 100; barra.value = 0;
    barra.setAttribute("aria-label", "Progresso de " + it.file.name);
    var sit = document.createElement("span");
    sit.className = "envio-situacao";
    sit.setAttribute("role", "status");
    li.appendChild(nome); li.appendChild(barra); li.appendChild(sit);
    lista.appendChild(li);
    it.li = li; it.barra = barra; it.sit = sit;
    atualizarLinha(it, "aguardando", "Na fila", 0);
  }

  function atualizarLinha(it, estado, mensagem, pct) {
    it.estado = estado;
    it.li.setAttribute("data-estado", estado);
    it.sit.textContent = mensagem;
    if (typeof pct === "number") it.barra.value = pct;
  }

  function atualizarResumo() {
    var enviadas = itens.filter(function (i) { return i.estado === "enviada"; }).length;
    var falhas = itens.filter(function (i) { return i.estado === "falhou"; }).length;
    var emAndamento = itens.filter(function (i) { return i.estado === "processando" || i.estado === "enviando" || i.estado === "aguardando"; }).length;
    raiz.setAttribute("data-total", String(itens.length));
    raiz.setAttribute("data-enviadas", String(enviadas));
    raiz.setAttribute("data-falhas", String(falhas));
    raiz.setAttribute("data-ocupado", emAndamento > 0 ? "1" : "0");
    var t = enviadas + " de " + itens.length + " fotos enviadas";
    if (falhas > 0) t += "; " + falhas + (falhas === 1 ? " falhou" : " falharam") + ". Você pode tentar de novo só " + (falhas === 1 ? "a que falhou" : "as que falharam") + ".";
    else if (emAndamento === 0 && itens.length > 0) t += ". Tudo certo.";
    resumo.textContent = t;
    repetir.hidden = !(falhas > 0 && emAndamento === 0);
    concluir.hidden = !(enviadas > 0 && emAndamento === 0);
  }

  async function postJson(url, corpo) {
    var r = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    var dados = null;
    try { dados = await r.json(); } catch (e) { dados = null; }
    return { status: r.status, dados: dados };
  }

  function enviarArquivo(url, blob, aoProgredir) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open("PUT", url);
      x.setRequestHeader("content-type", "image/jpeg");
      x.upload.onprogress = function (e) { if (e.lengthComputable) aoProgredir(e.loaded); };
      x.onload = function () {
        var dados = null;
        try { dados = JSON.parse(x.responseText); } catch (e) { dados = null; }
        if (x.status >= 200 && x.status < 300) resolve(dados);
        else reject(new Error((dados && dados.mensagem) || ("O servidor recusou o arquivo (código " + x.status + ").")));
      };
      x.onerror = function () { reject(new Error("A conexão falhou durante o envio.")); };
      x.onabort = function () { reject(new Error("O envio foi cancelado.")); };
      x.send(blob);
    });
  }

  async function executar(it) {
    try {
      if (!it.previa) {
        atualizarLinha(it, "processando", "Preparando a prévia com a marca…", 2);
        iniciarWorker();
        var buffer = await it.file.arrayBuffer();
        var r = await processar(buffer, it.semente);
        it.previa = r.previa; it.miniatura = r.miniatura; it.largura = r.largura; it.altura = r.altura;
      }
      if (!it.fotoId) {
        var res = await postJson("/galerias/" + galeria + "/fotos", {
          nome: it.file.name, largura: it.largura, altura: it.altura, semente: it.semente,
          bytes: { alta: it.file.size, previa: it.previa.size, miniatura: it.miniatura.size },
        });
        if (res.status !== 201) { it.semRecuperacao = res.status === 409 || res.status === 413 || res.status === 422; throw new Error((res.dados && res.dados.mensagem) || "O servidor recusou a foto."); }
        it.fotoId = res.dados.foto.id; it.objetos = res.dados.objetos; it.feitos = {};
      }
      var total = it.file.size + it.previa.size + it.miniatura.size;
      var base = 0;
      var partes = [["alta", it.file], ["previa", it.previa], ["miniatura", it.miniatura]];
      for (var i = 0; i < partes.length; i++) {
        var nomeVar = partes[i][0], blob = partes[i][1];
        if (!it.feitos[nomeVar]) {
          atualizarLinha(it, "enviando", "Enviando arquivo " + (i + 1) + " de 3…", 5 + (base / total) * 90);
          var antes = base;
          await enviarArquivo("/galerias/" + galeria + "/fotos/" + it.fotoId + "/" + nomeVar, blob, function (carregado) {
            it.barra.value = 5 + ((antes + carregado) / total) * 90;
          });
          it.feitos[nomeVar] = true;
        }
        base += blob.size;
      }
      var fim = await postJson("/galerias/" + galeria + "/fotos/" + it.fotoId + "/concluir", {});
      if (fim.status !== 200) throw new Error((fim.dados && fim.dados.mensagem) || "Não foi possível concluir a foto.");
      it.previa = null; it.miniatura = null; // libera a memoria
      atualizarLinha(it, "enviada", "Enviada", 100);
    } catch (e) {
      if (it.semRecuperacao && it.fotoId) { /* reserva recusada: nada a limpar */ }
      atualizarLinha(it, "falhou", "Falhou: " + (e && e.message ? e.message : "erro desconhecido"), it.barra.value);
    }
  }

  async function rodar() {
    if (rodando) return;
    rodando = true;
    atualizarResumo();
    for (;;) {
      var proximo = itens.find(function (i) { return i.estado === "aguardando"; });
      if (!proximo) break;
      await executar(proximo);
      atualizarResumo();
    }
    rodando = false;
    atualizarResumo();
  }

  function adicionar(arquivos) {
    var novos = Array.prototype.slice.call(arquivos);
    for (var i = 0; i < novos.length; i++) {
      var f = novos[i];
      var it = { file: f, semente: sementeAleatoria(), estado: "aguardando", feitos: {} };
      criarLinha(it);
      itens.push(it);
      var ehJpeg = /\.jpe?g$/i.test(f.name) || f.type === "image/jpeg";
      var jaNaFila = itens.filter(function (x) { return x.estado !== "falhou"; }).length;
      if (!ehJpeg) atualizarLinha(it, "falhou", "Falhou: só fotos JPEG são aceitas.", 0);
      else if (f.size > maxArquivo) atualizarLinha(it, "falhou", "Falhou: a foto passa do limite de " + Math.floor(maxArquivo / 1048576) + " MB por arquivo.", 0);
      else if (jaNaFila > restantes) atualizarLinha(it, "falhou", "Falhou: o limite de fotos desta galeria foi atingido.", 0);
      if (it.estado === "falhou") it.definitivo = true;
    }
    rodar();
  }

  botao.addEventListener("click", function () { entrada.click(); });
  entrada.addEventListener("change", function () { if (entrada.files && entrada.files.length) adicionar(entrada.files); entrada.value = ""; });
  soltar.addEventListener("dragover", function (e) { e.preventDefault(); soltar.classList.add("sobre"); });
  soltar.addEventListener("dragleave", function () { soltar.classList.remove("sobre"); });
  soltar.addEventListener("drop", function (e) {
    e.preventDefault(); soltar.classList.remove("sobre");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) adicionar(e.dataTransfer.files);
  });
  repetir.addEventListener("click", function () {
    // so o que falhou e PODE ser tentado de novo (arquivo recusado por tipo/tamanho/limite continua recusado)
    itens.forEach(function (i) { if (i.estado === "falhou" && !i.definitivo) atualizarLinha(i, "aguardando", "Na fila para tentar de novo", i.barra.value); });
    rodar();
  });
  concluir.addEventListener("click", function () { window.location.reload(); });
  atualizarResumo();
})();
`;

/** "Ver como a cliente": consulta a API a cada poucos segundos; despublicou, a tela some com as fotos e avisa. */
export const JS_VER = String.raw`// Ver como a cliente (G06): usa a sessao da fotografa. Despublicada, a API recusa e a tela mostra o aviso.
(function () {
  "use strict";
  var raiz = document.getElementById("ver");
  if (!raiz) return;
  var api = raiz.getAttribute("data-api");
  var grade = document.getElementById("ver-grade");
  var aviso = document.getElementById("ver-aviso");
  async function atualizar() {
    try {
      var r = await fetch(api, { credentials: "same-origin", headers: { accept: "application/json" } });
      if (r.status === 200) {
        var d = await r.json();
        var imgs = grade.querySelectorAll("img");
        for (var i = 0; i < imgs.length && i < d.fotos.length; i++) imgs[i].src = d.fotos[i].previa;
        return;
      }
      var msg = "Esta galeria não está mais publicada. A cliente não a vê.";
      try { var e = await r.json(); if (e && e.mensagem) msg = e.mensagem; } catch (x) { /* mantem a mensagem padrao */ }
      grade.textContent = "";
      aviso.textContent = msg;
      aviso.hidden = false;
      raiz.setAttribute("data-publicada", "0");
      clearInterval(relogio);
    } catch (e) { /* sem rede: tenta de novo no proximo ciclo */ }
  }
  var relogio = setInterval(atualizar, 15000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) atualizar(); });
  window.__verAtualizar = atualizar;
})();
`;
