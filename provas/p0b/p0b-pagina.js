// Prova P0-B: orquestra o lote de 40 fotos, uma por vez, e mede. Nao envia nada a lugar nenhum.
(function () {
  "use strict";
  const TOTAL = 40;
  const METAS = { mediaMs: 4000, porFotoMs: 4000, loteMs: 180000, memoriaBytes: 1.5 * 1024 * 1024 * 1024 };
  const $ = (id) => document.getElementById(id);
  const ms = (n) => (n == null ? "-" : n.toFixed(0));
  const mb = (n) => (n == null ? "-" : (n / 1048576).toFixed(1));

  function celula(tr, texto, tag) {
    const td = document.createElement(tag || "td");
    td.textContent = texto;
    tr.appendChild(td);
    return td;
  }

  function maquina() {
    return {
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency == null ? null : navigator.hardwareConcurrency,
      deviceMemoryGB: navigator.deviceMemory == null ? null : navigator.deviceMemory,
      crossOriginIsolated: self.crossOriginIsolated === true,
      memoriaHeapDisponivel: !!(performance.memory && performance.memory.usedJSHeapSize != null),
      medirMemoriaUADisponivel: typeof performance.measureUserAgentSpecificMemory === "function",
    };
  }

  async function memoriaUA() {
    if (typeof performance.measureUserAgentSpecificMemory !== "function" || !self.crossOriginIsolated) return null;
    try {
      const r = await performance.measureUserAgentSpecificMemory();
      return r.bytes;
    } catch (e) {
      return null;
    }
  }

  function heapPrincipal() {
    const m = performance.memory;
    return m && m.usedJSHeapSize != null ? m.usedJSHeapSize : null;
  }

  function maximo(lista) {
    const v = lista.filter((x) => x != null);
    return v.length ? Math.max.apply(null, v) : null;
  }

  function criarExecutor(usarWorker) {
    if (!usarWorker || typeof Worker !== "function") {
      return { modo: "pagina (sem worker)", processar: (b, i) => self.P0B.processarFoto(b, i), fechar() {} };
    }
    const w = new Worker("/provas/p0b/p0b-worker.js");
    return {
      modo: "web worker",
      processar(buffer, indice) {
        return new Promise((resolve, reject) => {
          w.onmessage = (ev) => (ev.data.ok ? resolve(ev.data.resultado) : reject(new Error(ev.data.erro)));
          w.onerror = (ev) => reject(new Error(ev.message || "erro no worker"));
          w.postMessage({ buffer: buffer, indice: indice }, [buffer]);
        });
      },
      fechar() { w.terminate(); },
    };
  }

  async function executar() {
    $("iniciar").disabled = true;
    $("estado").textContent = "Em andamento...";
    const exec = criarExecutor($("usar-worker").checked);
    const quantidade = Math.min(TOTAL, Math.max(1, Number($("qtd").value) || TOTAL));
    const corpo = $("corpo");
    corpo.textContent = "";

    // Mede travamento da tela: maior atraso do temporizador de 50 ms na pagina.
    let maiorAtrasoMs = 0;
    let ultimo = performance.now();
    const monitor = setInterval(() => {
      const agora = performance.now();
      maiorAtrasoMs = Math.max(maiorAtrasoMs, agora - ultimo - 50);
      ultimo = agora;
    }, 50);

    const memUA = [];
    const antes = await memoriaUA();
    if (antes != null) memUA.push({ aposFotos: 0, bytes: antes });
    const heapInicial = heapPrincipal();

    const fotos = [];
    const falhas = [];
    let somaLoteMs = 0;
    const inicioRelogio = performance.now();
    for (let i = 1; i <= quantidade; i++) {
      const nome = String(i).padStart(3, "0");
      const tInicio = performance.now();
      try {
        const resp = await fetch("/provas/p0b/imagens/" + nome + ".jpg", { cache: "no-store" });
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        const buffer = await resp.arrayBuffer();
        const tBuscado = performance.now();
        const tamanhoOriginal = buffer.byteLength;
        const r = await exec.processar(buffer, i);
        r.buscarMs = tBuscado - tInicio;
        r.totalMs = performance.now() - tInicio;
        r.tamanhoOriginalBytes = tamanhoOriginal;
        r.heapPrincipalBytes = heapPrincipal();
        somaLoteMs += r.totalMs;
        fotos.push(r);
        const tr = document.createElement("tr");
        [nome, ms(r.buscarMs), ms(r.decodificarMs), ms(r.reduzirMarcarMs), ms(r.codificarMs), ms(r.processarMs), ms(r.totalMs), mb(r.tamanhoPreviaBytes), mb(maximo([r.heapBytes, r.heapPrincipalBytes]))].forEach((t) => celula(tr, t));
        corpo.appendChild(tr);
      } catch (e) {
        somaLoteMs += performance.now() - tInicio;
        const erro = String(e && e.message ? e.message : e);
        falhas.push({ indice: i, erro: erro });
        const tr = document.createElement("tr");
        celula(tr, nome);
        celula(tr, "FALHA: " + erro).colSpan = 8;
        corpo.appendChild(tr);
      }
      $("estado").textContent = "Foto " + i + " de " + quantidade;
      if (i % 10 === 0 && i < quantidade) {
        const b = await memoriaUA();
        if (b != null) memUA.push({ aposFotos: i, bytes: b });
      }
    }
    const relogioTotalMs = performance.now() - inicioRelogio;
    clearInterval(monitor);
    exec.fechar();
    const fim = await memoriaUA();
    if (fim != null) memUA.push({ aposFotos: quantidade, bytes: fim });

    const proc = fotos.map((f) => f.processarMs);
    const tot = fotos.map((f) => f.totalMs);
    const soma = (a) => a.reduce((x, y) => x + y, 0);
    const picoHeap = maximo(fotos.flatMap((f) => [f.heapBytes, f.heapPrincipalBytes]));
    const picoUA = maximo(memUA.map((m) => m.bytes));
    const resumo = {
      fotosProcessadas: fotos.length,
      falhas: falhas.length,
      mediaProcessarMs: proc.length ? soma(proc) / proc.length : null,
      maxProcessarMs: proc.length ? Math.max.apply(null, proc) : null,
      mediaTotalPorFotoMs: tot.length ? soma(tot) / tot.length : null,
      maxTotalPorFotoMs: tot.length ? Math.max.apply(null, tot) : null,
      loteSomaFotosMs: somaLoteMs,
      loteRelogioMs: relogioTotalMs,
      picoHeapBytes: picoHeap,
      heapInicialBytes: heapInicial,
      picoMemoriaUABytes: picoUA,
      maiorAtrasoDaTelaMs: maiorAtrasoMs,
    };
    const metas = {
      mediaPorFotoAte4s: resumo.mediaTotalPorFotoMs != null && resumo.mediaTotalPorFotoMs <= METAS.mediaMs,
      nenhumaFotoAcimaDe4s: resumo.maxTotalPorFotoMs != null && resumo.maxTotalPorFotoMs <= METAS.porFotoMs,
      loteAte3min: somaLoteMs <= METAS.loteMs,
      memoriaAte1_5GB: picoUA != null ? picoUA <= METAS.memoriaBytes : (picoHeap != null ? picoHeap <= METAS.memoriaBytes : null),
      memoriaObs: "Nenhuma das duas leituras mede a memoria total da aba (heap JS e/ou memoria atribuida pelo navegador, sem GPU/nativa); confirmar o pico no Gerenciador de tarefas do navegador (Shift+Esc).",
      telaResponde1s: maiorAtrasoMs <= 1000,
      semFalhas: falhas.length === 0,
    };
    window.__p0b = {
      concluidoEm: new Date().toISOString(),
      modo: exec.modo,
      quantidade: quantidade,
      maquina: maquina(),
      metasUsadas: METAS,
      resumo: resumo,
      metas: metas,
      memoriaUA: memUA,
      falhas: falhas,
      fotos: fotos,
    };
    const linhas = [
      ["Modo", exec.modo],
      ["Fotos processadas / falhas", fotos.length + " / " + falhas.length],
      ["Média por foto (buscar+processar), ms", ms(resumo.mediaTotalPorFotoMs) + " (meta ≤ 4000)"],
      ["Maior foto, ms", ms(resumo.maxTotalPorFotoMs) + " (meta ≤ 4000)"],
      ["Lote, s (soma das fotos)", (somaLoteMs / 1000).toFixed(1) + " (meta ≤ 180)"],
      ["Lote, s (relógio, inclui medições de memória)", (relogioTotalMs / 1000).toFixed(1)],
      ["Pico heap JS, MB", mb(picoHeap)],
      ["Pico memória (measureUserAgentSpecificMemory), MB", mb(picoUA)],
      ["Maior atraso da tela, ms", ms(maiorAtrasoMs) + " (meta ≤ 1000)"],
      ["Navegador", navigator.userAgent],
      ["Núcleos / memória do aparelho (GB)", navigator.hardwareConcurrency + " / " + navigator.deviceMemory],
    ];
    const res = $("resumo");
    res.textContent = "";
    linhas.forEach((l) => { const tr = document.createElement("tr"); celula(tr, l[0], "th"); celula(tr, l[1]); res.appendChild(tr); });
    $("json").value = JSON.stringify(window.__p0b, null, 2);
    $("estado").textContent = "Concluído. Resultado em window.__p0b. Confira o pico no Gerenciador de tarefas do navegador (Shift+Esc).";
    $("iniciar").disabled = false;
  }

  $("iniciar").addEventListener("click", () => { executar(); });
  $("maquina").textContent = JSON.stringify(maquina(), null, 2);
})();
