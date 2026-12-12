// Modelo de pagina. Recebe texto simples ou HtmlSeguro; texto e sempre escapado.
import { html, escapar, bruto, type HtmlSeguro, type Interpolavel } from "./html.ts";
import { hrefSeguro, daLista, ID_COMPONENTE } from "./seguranca.ts";
import { MARCADOR_TEMA, seletorTema } from "./tema.ts";

export type ItemMenu = { rotulo: string; href?: string; chave: string; icone: string; /** no celular fica no menu "Mais" */ extra?: boolean };

export const MENU: readonly ItemMenu[] = [
  { chave: "inicio", rotulo: "Início", href: "/inicio", icone: "inicio" },
  { chave: "agenda", rotulo: "Agenda", href: "/agenda", icone: "agenda" },
  { chave: "clientes", rotulo: "Clientes", href: "/clientes", icone: "clientes" },
  { chave: "financeiro", rotulo: "Financeiro (em breve)", icone: "financeiro", extra: true },
  { chave: "galerias", rotulo: "Galerias", href: "/galerias", icone: "galerias", extra: true },
  { chave: "configuracoes", rotulo: "Configurações", href: "/configuracoes", icone: "config" },
  { chave: "tema", rotulo: "Tema claro ou escuro", href: "/configuracoes#tema", icone: "tema", extra: true },
  { chave: "auditoria", rotulo: "Histórico de ações", href: "/auditoria", icone: "historico", extra: true },
  { chave: "sair", rotulo: "Sair", href: "/sair", icone: "sair", extra: true },
];

export interface OpcoesPagina {
  titulo: string;
  estudio: string;
  ativo?: string;
  dataTexto?: string;
  /** Tela-mae: mostra "Voltar para <rotulo>" (link real) no topo, antes do titulo. Obrigatorio em telas de detalhe. */
  voltar?: { rotulo: string; href: string };
  conteudo: HtmlSeguro;
}

/** Icone Phosphor Light do sprite local (/assets/icones.svg). Decorativo: o texto ao lado e o nome acessivel. */
export function icone(id: string): HtmlSeguro {
  if (!ID_COMPONENTE.test(id)) throw new RangeError("icone fora do padrao permitido");
  return html`<svg class="ico" aria-hidden="true" focusable="false"><use href="/assets/icones.svg#${id}"/></svg>`;
}

export const CABECA = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#121212" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#F2F2F2" media="(prefers-color-scheme: light)">
<link rel="preload" href="/assets/fontes/InstrumentSans-Variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fontes/InstrumentSerif-Regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/app.css">`;

/** "Voltar para <tela-mae>": link real (sem history.back nem JavaScript), alvo de toque de 44 px. */
export function linkVoltar(rotulo: string, href: string): HtmlSeguro {
  return html`<a class="voltar" href="${hrefSeguro(href)}">${icone("voltar")}<span>Voltar para ${rotulo}</span></a>`;
}

export function menu(ativo?: string): HtmlSeguro {
  const itens = MENU.map((i) => {
    const cls = i.extra ? ' class="nav-extra"' : "";
    return i.href
      ? html`<li${bruto(cls)}><a href="${hrefSeguro(i.href)}"${i.chave === ativo ? bruto(' aria-current="page"') : ""}>${icone(i.icone)}<span>${i.rotulo}</span></a></li>`
      : html`<li class="soon">${icone(i.icone)}<span>${i.rotulo}</span></li>`;
  });
  // Celular: os itens extras ficam num menu "Mais" (sem JavaScript, <details>). Mesmos destinos, so apresentacao.
  const mais = MENU.filter((i) => i.extra).map((i) =>
    i.href
      ? html`<li><a href="${hrefSeguro(i.href)}"${i.chave === ativo ? bruto(' class="atual"') : ""}>${icone(i.icone)}<span>${i.rotulo}</span></a></li>`
      : html`<li class="soon">${icone(i.icone)}<span>${i.rotulo}</span></li>`,
  );
  const botaoMais = html`<li class="nav-mais"><details><summary>${icone("mais")}<span>Mais</span></summary><ul class="mais-lista">${mais}</ul></details></li>`;
  return html`<nav class="nav" aria-label="Principal"><p class="brand"><span class="brand-marca" aria-hidden="true">P</span><span class="brand-nome">Primeira Luz</span></p><ul>${itens}${botaoMais}</ul></nav>`;
}

export function pagina(o: OpcoesPagina): string {
  return html`<!doctype html>
<html lang="pt-BR" ${bruto(MARCADOR_TEMA)}>
<head>
${bruto(CABECA)}
<title>${o.titulo} - ${o.estudio}</title>
</head>
<body>
<a class="skip" href="#main">Ir para o conteúdo</a>
<div class="app">
${menu(o.ativo)}
<div class="content">
<header class="top"><p class="studio">${o.estudio}</p>${o.dataTexto ? html`<span class="muted small">${o.dataTexto}</span>` : ""}</header>
<main id="main">
${o.voltar ? linkVoltar(o.voltar.rotulo, o.voltar.href) : ""}${o.conteudo}
</main>
</div>
</div>
</body>
</html>
`.valor;
}

/** Pagina sem menu (login). */
export function paginaSimples(titulo: string, conteudo: HtmlSeguro): string {
  return html`<!doctype html>
<html lang="pt-BR" ${bruto(MARCADOR_TEMA)}>
<head>
${bruto(CABECA)}
<title>${titulo}</title>
</head>
<body>
<main class="auth" id="main"><div class="auth-caixa"><p class="auth-marca">Primeira Luz</p>${conteudo}<div class="auth-tema">${seletorTema()}</div></div></main>
</body>
</html>
`.valor;
}

// ---------- componentes ----------
export type TipoAlerta = "error" | "ok" | "warn" | "info";

export function alerta(tipo: TipoAlerta, titulo: string, texto?: Interpolavel): HtmlSeguro {
  daLista(tipo, TIPOS_ALERTA, "tipo");
  const papel = tipo === "error" ? bruto(' role="alert"') : bruto(' role="status"');
  const ic = { error: "erro", ok: "ok", warn: "aviso", info: "info" }[tipo];
  return html`<div class="alert alert-${tipo}"${papel}>${icone(ic)}<div class="alert-texto"><strong>${titulo}</strong>${texto ?? ""}</div></div>`;
}

export const VARIANTES_BOTAO = ["", "secondary", "danger"] as const;
export const TIPOS_ALERTA: readonly TipoAlerta[] = ["error", "ok", "warn", "info"];
export const AUTOCOMPLETAR = ["username", "current-password", "off"] as const;
export const TIPOS_CAMPO = ["text", "email", "password", "tel", "search", "date", "time", "number"] as const;

export function botao(rotulo: string, href: string, variante: "" | "secondary" | "danger" = ""): HtmlSeguro {
  daLista(variante, VARIANTES_BOTAO, "variante");
  const cls = variante ? `btn btn-${variante}` : "btn";
  return html`<a class="${cls}" href="${hrefSeguro(href)}">${rotulo}</a>`;
}

export function campoTexto(o: { id: string; nome: string; rotulo: string; valor?: string; tipo?: "text" | "email" | "password" | "tel" | "search" | "date" | "time" | "number"; obrigatorio?: boolean; erro?: string; dica?: string; autocompletar?: "username" | "current-password" | "off" }): HtmlSeguro {
  const tipo = daLista(o.tipo ?? "text", TIPOS_CAMPO, "tipo");
  if (typeof o.id !== "string" || !ID_COMPONENTE.test(o.id)) throw new RangeError("id fora do padrao permitido");
  const descr = [o.dica ? `${o.id}-dica` : "", o.erro ? `${o.id}-erro` : ""].filter(Boolean).join(" ");
  return html`<div class="field"><label for="${o.id}">${o.rotulo}${o.obrigatorio ? html` <span class="req" aria-hidden="true">*</span>` : ""}</label>
<input type="${tipo}" id="${o.id}" name="${o.nome}" value="${o.valor ?? ""}"${o.obrigatorio ? bruto(" required") : ""}${o.erro ? bruto(' aria-invalid="true"') : ""}${o.autocompletar ? html` autocomplete="${daLista(o.autocompletar, AUTOCOMPLETAR, "autocompletar")}"` : ""}${descr ? html` aria-describedby="${descr}"` : ""}>
${o.dica ? html`<span class="hint" id="${o.id}-dica">${o.dica}</span>` : ""}${o.erro ? html`<span class="error-msg" id="${o.id}-erro">${o.erro}</span>` : ""}</div>`;
}

export function campoAreaTexto(o: { id: string; nome: string; rotulo: string; valor?: string; linhas?: number; erro?: string; dica?: string }): HtmlSeguro {
  if (typeof o.id !== "string" || !ID_COMPONENTE.test(o.id)) throw new RangeError("id fora do padrao permitido");
  const linhas = Number.isInteger(o.linhas) && (o.linhas as number) > 0 && (o.linhas as number) <= 20 ? (o.linhas as number) : 4;
  const descr = [o.dica ? `${o.id}-dica` : "", o.erro ? `${o.id}-erro` : ""].filter(Boolean).join(" ");
  return html`<div class="field"><label for="${o.id}">${o.rotulo}</label>
<textarea id="${o.id}" name="${o.nome}" rows="${linhas}"${o.erro ? bruto(' aria-invalid="true"') : ""}${descr ? html` aria-describedby="${descr}"` : ""}>${o.valor ?? ""}</textarea>
${o.dica ? html`<span class="hint" id="${o.id}-dica">${o.dica}</span>` : ""}${o.erro ? html`<span class="error-msg" id="${o.id}-erro">${o.erro}</span>` : ""}</div>`;
}

export function campoSelecao(o: { id: string; nome: string; rotulo: string; opcoes: readonly (readonly [string, string])[]; valor?: string; vazio?: string; erro?: string }): HtmlSeguro {
  if (typeof o.id !== "string" || !ID_COMPONENTE.test(o.id)) throw new RangeError("id fora do padrao permitido");
  return html`<div class="field"><label for="${o.id}">${o.rotulo}</label>
<select id="${o.id}" name="${o.nome}"${o.erro ? html` aria-invalid="true" aria-describedby="${o.id}-erro"` : ""}>
${o.vazio !== undefined ? html`<option value="">${o.vazio}</option>` : ""}${o.opcoes.map(([v, r]) => html`<option value="${v}"${v === o.valor ? bruto(" selected") : ""}>${r}</option>`)}
</select>${o.erro ? html`<span class="error-msg" id="${o.id}-erro">${o.erro}</span>` : ""}</div>`;
}

/** Resumo de erros no topo do formulario: cada item leva ao campo (ancora). */
export function resumoErros(itens: readonly { campo: string; texto: string }[]): HtmlSeguro {
  if (itens.length === 0) return html``;
  return html`<div class="alert alert-error" role="alert">${icone("erro")}<div class="alert-texto"><strong>Não foi possível salvar. Corrija ${itens.length === 1 ? "1 campo" : `${itens.length} campos`}:</strong>
<ul class="lista-erros">${itens.map((i) => html`<li><a href="#${i.campo}">${i.texto}</a></li>`)}</ul></div></div>`;
}

export function cartao(titulo: string, conteudo: Interpolavel): HtmlSeguro {
  return html`<section class="card"><h2>${titulo}</h2>${conteudo}</section>`;
}

export { escapar };
