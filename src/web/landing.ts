// Landing publica /apresentacao (TSK-0043, DEC-0020/0021/0022). Somente leitura: sem sessao, sem cookie, sem formulario, sem coleta.
// Textos: design/landing/textos.md (TSK-0042) com os ajustes do PM. Telas de exemplo: capturas reais com dados ficticios da semente.
// O numero do WhatsApp NUNCA fica no codigo: vem da configuracao (variavel de ambiente WHATSAPP_CONTATO), so digitos, 10 a 15.
import { html, bruto, type HtmlSeguro } from "./html.ts";
import { icone } from "./pagina.ts";
import { hrefSeguro } from "./seguranca.ts";
import { MARCADOR_TEMA, seletorTema } from "./tema.ts";
import { IMAGENS_LANDING } from "./assets-landing.ts";

const NUMERO_VALIDO = /^\d{10,15}$/;

export const MSG_WHATSAPP = {
  conhecer: "Olá! Vi a Primeira Luz e quero conhecer.",
  planos: "Olá! Vi os planos da Primeira Luz e quero saber mais.",
} as const;

/** Devolve o numero so se for 10 a 15 digitos; qualquer outra coisa (vazio, letras, mais, espacos) vira null. */
export function numeroContato(valor: string | undefined | null): string | null {
  return typeof valor === "string" && NUMERO_VALIDO.test(valor) ? valor : null;
}

/** https://wa.me/<numero>?text=<mensagem codificada>, ou null quando o numero esta ausente/invalido. */
export function linkWhatsapp(valor: string | undefined | null, mensagem: string): string | null {
  const n = numeroContato(valor);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(mensagem)}` : null;
}

type Situacao = "teste" | "construcao" | "ideia";
const SELO: Record<Situacao, [string, string]> = { teste: ["Em teste", "chip chip-teste"], construcao: ["Em construção", "chip"], ideia: ["Ideia, sem data", "chip"] };
const selo = (s: Situacao) => html`<span class="${SELO[s][1]}">${SELO[s][0]}</span>`;

function tela(nome: string, legenda: string, primeira = false): HtmlSeguro {
  const i = IMAGENS_LANDING[nome];
  const alt = `Tela de exemplo do painel: ${legenda}. Dados fictícios.`;
  return html`<figure class="tela"><div class="tela-moldura"><div class="tela-barra" aria-hidden="true"><i></i><i></i><i></i></div>
<img src="/assets/landing/${nome}.jpg" width="${i.largura}" height="${i.altura}" alt="${alt}" ${bruto(primeira ? 'fetchpriority="high"' : 'loading="lazy" decoding="async"')}></div>
<figcaption>Tela de exemplo, dados fictícios.</figcaption></figure>`;
}

export function paginaLanding(contato?: string | null): string {
  const wa = (mensagem: string, classe: string, rotulo = "Quero conhecer primeiro"): HtmlSeguro => {
    const href = linkWhatsapp(contato, mensagem);
    return href ? html`<a class="${classe}" href="${hrefSeguro(href)}" target="_blank" rel="noopener noreferrer">${rotulo}<span class="sr-only"> (abre o WhatsApp em nova aba)</span></a>` : html``;
  };
  const temWa = numeroContato(contato) !== null;

  const beneficios: [string, string, string][] = [
    ["clientes", "Tudo num só lugar", "Cadastro da cliente, dia do ensaio, valor combinado e fotos ficam juntos. Chega de procurar informação entre planilha, agenda e conversa."],
    ["agenda", "Agenda sem conflito", "O sistema avisa quando dois ensaios batem no horário. Também avisa quando o intervalo entre ensaios externos fica curto."],
    ["financeiro", "Controle de pagamentos sem constrangimento", "Você registra sinal, saldo e pagamentos de cada ensaio e vê quem ainda deve. (Em construção.)"],
    ["galerias", "Entrega com mais cuidado", "A galeria é privada, tem marca d'água com o nome da cliente e registra quando foi aberta. As fotos finais só saem quando você libera. (Em construção.)"],
    ["whatsapp", "Pensado para o WhatsApp", "Você abre a conversa com a mensagem pronta e revisa antes de enviar. O sistema não manda nada sozinho."],
    ["cadeado", "Dados de gestantes e crianças com mais respeito", "Informações sensíveis ficam em área separada, com registro de consentimento."],
  ];

  const recursos: [string, Situacao, string][] = [
    ["Clientes", "teste", "Cadastre uma cliente de forma rápida: nome e WhatsApp bastam. Complete o resto depois, com filhos, data prevista do parto e observações. Busque e filtre por tipo de ensaio."],
    ["Agenda", "teste", "Veja o dia, a semana e o mês. Marque ensaios no estúdio ou externos, remarque sem perder o histórico e acompanhe o status de cada um."],
    ["Início do dia", "teste", "Abra o sistema e veja o que importa: ensaios de hoje, próximos sete dias e ensaios aguardando sinal."],
    ["Mensagens de WhatsApp prontas", "teste", "Confirme ou lembre um ensaio com texto preenchido: nome, data, hora e local. Você edita os modelos."],
    ["Consentimentos e dados sensíveis", "teste", "Registre o que a família autorizou e quando. O uso de imagem em portfólio e redes sociais começa como \"não autorizado\"."],
    ["Histórico de ações", "teste", "Veja quem fez o quê no seu estúdio."],
    ["Financeiro por ensaio", "construcao", "Valor combinado, sinal, saldo e pagamentos recebidos. É um controle: o sistema não cobra nem recebe por você, e não há pagamento no site."],
    ["Área da cliente", "construcao", "A cliente abre um link pessoal no celular e vê data, local, orientações e saldo. Fala com você pelo WhatsApp com um toque."],
    ["Galeria protegida", "construcao", "Prévias com marca d'água e resolução reduzida, escolha de favoritas pela cliente, liberação das fotos finais por você, prazo de acesso e registro de acessos."],
    ["Agenda especial", "construcao", "Para quem faz Natal, Páscoa, Dia das Mães ou outra data: crie um período com vagas e acompanhe ensaios e receita. Quem não faz eventos simplesmente não usa."],
    ["Exportar seus dados", "construcao", "Leve clientes, ensaios e pagamentos para uma planilha quando quiser."],
    ["Mais adiante", "ideia", "Biblioteca de poses e referências, agendamento online pela cliente e mais. Sem data: depende do piloto e do que as fotógrafas pedirem."],
  ];

  const protecao = [
    "Marca d'água com o nome ou código da cliente em cada galeria.",
    "Prévias em resolução reduzida.",
    "Link pessoal e código de acesso, com limite de tentativas.",
    "Prazo de acesso e possibilidade de revogar o link.",
    "Registro de quando a galeria foi aberta.",
    "Fotos finais, sem marca, só depois que você libera.",
  ];

  const faq: [string, string][] = [
    ["O que já funciona hoje?", "Cadastro de clientes, agenda de ensaios, início do dia, mensagens de WhatsApp prontas, consentimentos e histórico de ações. Hoje isso roda apenas em teste, com dados fictícios. Financeiro, área da cliente e galeria protegida estão em construção."],
    ["Com quem a Primeira Luz está sendo testada?", "Com um estúdio-piloto que fotografa gestante, recém-nascido, família e datas comemorativas e dá retorno sobre o que funciona na rotina."],
    ["Quando o produto estará disponível?", "Ainda não há data. Ela será informada quando o piloto estiver validado."],
    ["Dá para impedir print das fotos?", "Não. Nenhum sistema consegue impedir print nem foto da tela com outro aparelho. O que fazemos é dificultar e deixar rastro: marca d'água com o nome da cliente, prévias em resolução reduzida, link pessoal com código, prazo de acesso e registro de quando a galeria foi aberta. As fotos finais, sem marca, só saem quando você libera."],
    ["Quanto custa?", "Os planos ainda estão em definição. Nada é cobrado hoje."],
    ["O sistema cobra minhas clientes?", "Não. O financeiro é um controle: você registra o que recebeu. Não há pagamento no site, e pagamento online não faz parte da primeira versão."],
    ["O sistema envia mensagens sozinho?", "Não. Ele abre o WhatsApp com a mensagem pronta. Você revisa e envia."],
    ["O site guarda meu contato se eu clicar em \"Quero conhecer primeiro\"?", "Não. O botão abre uma conversa no seu WhatsApp, com uma mensagem pronta que você pode editar. O site não guarda dados de quem se interessa."],
    ["Preciso baixar algum aplicativo?", "Não. Funciona no navegador, no computador e no celular. O envio de fotos, na primeira versão, é pelo computador (Chrome ou Edge)."],
    ["Minhas clientes precisam criar conta?", "A ideia é que não: elas entram por um link pessoal e um código de acesso que você envia. Isso ainda será validado com clientes reais."],
    ["E os dados de gestantes e crianças?", "Informações sensíveis ficam em área separada, com registro de consentimento. Os dados de cada estúdio ficam isolados dos demais. A revisão jurídica dos termos ainda não foi feita."],
    ["Posso levar meus dados embora?", "A exportação para planilha está prevista. (Em construção.)"],
    ["Por quanto tempo as fotos ficam guardadas?", "Os prazos de guarda ainda estão em definição com o estúdio-piloto."],
    ["Funciona para quem não faz ensaios de Natal ou Páscoa?", "Sim. A agenda especial é opcional. Quem não faz eventos não precisa usar."],
    ["Os RAW e os originais ficam no sistema?", "Não. Originais e RAW ficam com você."],
  ];

  const links = html`<a href="#beneficios">Benefícios</a><a href="#recursos">Recursos</a><a href="#como-funciona">Como funciona</a><a href="#planos">Planos</a><a href="#perguntas">Perguntas</a>`;

  return html`<!doctype html>
<html lang="pt-BR" ${bruto(MARCADOR_TEMA)}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#121212" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#F2F2F2" media="(prefers-color-scheme: light)">
<meta name="description" content="Primeira Luz: clientes, agenda, controle financeiro e galeria privada para fotógrafos de gestante, recém-nascido, família e datas especiais. Em construção.">
<link rel="preload" href="/assets/fontes/InstrumentSans-Variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fontes/InstrumentSerif-Regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/landing.css">
<title>Primeira Luz: gestão e galeria privada para fotógrafos</title>
</head>
<body>
<a class="skip" href="#conteudo">Ir para o conteúdo</a>
<header class="nav"><div class="wrap nav-in">
<a class="marca" href="/apresentacao" aria-label="Primeira Luz, início da página">Primeira Luz</a>
<nav class="nav-links" aria-label="Seções da página">${links}</nav>
<a class="btn btn-quiet nav-entrar" href="/entrar">Entrar</a>
${wa(MSG_WHATSAPP.conhecer, "btn nav-cta")}
<details class="menu"><summary>${icone("mais")}<span>Menu</span></summary><div class="menu-painel">${links}${wa(MSG_WHATSAPP.conhecer, "btn")}${seletorTema()}</div></details>
</div></header>

<main id="conteudo">
<section class="sec hero" aria-labelledby="t-hero"><div class="wrap hero-grade">
<div class="hero-texto">
<h1 id="t-hero" class="anim anim-1">Seu estúdio organizado. Suas fotos entregues com cuidado.</h1>
<p class="lead anim anim-2">Clientes, agenda, controle financeiro e galeria privada num só lugar. Feito para quem fotografa gestantes, recém-nascidos, famílias e datas especiais.</p>
<p class="hero-nome anim anim-2">Primeira Luz, como o primeiro contato com a fotografia: a gestação, o nascimento, a primeira foto do bebê.</p>
<p class="hero-piloto anim anim-3">Em teste com um estúdio-piloto de gestante, recém-nascido, família e datas comemorativas.${temWa ? " Você pode conversar com a gente e acompanhar o que já funciona." : ""}</p>
<div class="acoes anim anim-4">${wa(MSG_WHATSAPP.conhecer, "btn")}<a class="btn btn-secondary" href="#como-funciona">Ver o que já existe</a></div>
<p class="selo-hero anim anim-4">Versão inicial em construção. Planos em definição.</p>
</div>
<div class="anim anim-5">${tela("inicio", "início do dia, com os ensaios de hoje e dos próximos dias", true)}</div>
</div></section>

<section class="sec sec-claro" id="beneficios" aria-labelledby="t-ben"><div class="wrap">
<div class="sec-cab"><span class="kicker">Benefícios</span><h2 id="t-ben">Menos papel solto. Mais tempo para fotografar.</h2></div>
<div class="grade grade-3">${beneficios.map(([ic, t, d]) => html`<article class="cartao">${icone(ic)}<h3>${t}</h3><p>${d}</p></article>`)}</div>
</div></section>

<section class="sec" id="recursos" aria-labelledby="t-rec"><div class="wrap">
<div class="sec-cab"><span class="kicker">Recursos</span><h2 id="t-rec">O que a Primeira Luz faz</h2>
<p class="lead">Cada item mostra a situação: "Em teste" roda hoje na versão de teste local, com dados fictícios; "Em construção" ainda não existe.</p></div>
<div class="grade grade-3">${recursos.map(([t, s, d]) => html`<article class="cartao recurso"><h3>${selo(s)}${t}</h3><p>${d}</p></article>`)}</div>
</div></section>

<section class="sec sec-claro" id="como-funciona" aria-labelledby="t-como"><div class="wrap">
<div class="sec-cab"><span class="kicker">Como funciona</span><h2 id="t-como">Do primeiro contato à entrega</h2>
<p class="lead">Esta seção usa telas de exemplo com dados fictícios. Tudo que aparece como protótipo mostra o que estamos construindo.</p></div>
<div class="grade grade-3 passos">
<article class="cartao passo"><span class="passo-num">1</span><h3>Cadastre a cliente ${selo("teste")}</h3><p>Nome e WhatsApp. O resto vem depois.</p>${tela("ficha", "ficha da cliente")}</article>
<article class="cartao passo"><span class="passo-num">2</span><h3>Marque o ensaio ${selo("teste")}</h3><p>Escolha data, hora e local. O sistema avisa se há conflito.</p>${tela("agenda", "agenda da semana")}</article>
<article class="cartao passo"><span class="passo-num">3</span><h3>Confirme pelo WhatsApp ${selo("teste")}</h3><p>Um toque abre a conversa com a mensagem pronta. Você revisa e envia.</p>${tela("mensagem", "mensagem preenchida")}</article>
<article class="cartao passo"><span class="passo-num">4</span><h3>Controle o pagamento ${selo("construcao")}</h3><p>Registre sinal e saldo do ensaio.</p><p class="proto">Protótipo navegável, ainda sem funcionamento real.</p></article>
<article class="cartao passo"><span class="passo-num">5</span><h3>Entregue a galeria ${selo("construcao")}</h3><p>A cliente abre pelo link, escolhe as favoritas e você libera as fotos finais.</p><p class="proto">Protótipo navegável, ainda sem funcionamento real.</p></article>
</div>
</div></section>

<section class="sec" id="protecao" aria-labelledby="t-prot"><div class="wrap protecao">
<div><span class="kicker">Proteção das fotos, com honestidade</span><h2 id="t-prot">Proteção que você pode explicar para a cliente</h2>
<p class="lead">Assim a cliente sabe que a galeria é privada e identificada. E você sabe por onde olhar se algo estranho acontecer.</p>
<p class="muted small">Galeria protegida: em construção.</p></div>
<div><div class="aviso"><strong>Dificulta e deixa rastro. Não impede print.</strong><p class="muted">Nenhum sistema consegue impedir um print ou uma foto da tela feita com outro aparelho. Quem diz o contrário promete o que ninguém entrega.</p></div>
<ul class="lista-prot">${protecao.map((t) => html`<li>${icone("ok")}<span>${t}</span></li>`)}</ul></div>
</div></section>

<section class="sec sec-claro" id="planos" aria-labelledby="t-planos"><div class="wrap">
<div class="sec-cab"><span class="kicker">Planos</span><h2 id="t-planos">Planos em definição</h2>
<p class="lead">Ainda não há planos nem valores definidos. Nada é cobrado hoje, e o site não recebe pagamento.</p>
${wa(MSG_WHATSAPP.planos, "btn")}${temWa ? html`<p class="cta-priv">O botão abre uma conversa no seu WhatsApp. Este site não guarda o seu contato.</p>` : ""}</div>
</div></section>

<section class="sec" id="prova-social" aria-labelledby="t-prova"><div class="wrap">
<div class="sec-cab"><span class="kicker">Prova social</span><h2 id="t-prova">Quem está testando com a gente</h2>
<p class="lead">A Primeira Luz está em teste com um estúdio-piloto de gestante, recém-nascido, família e datas comemorativas. O produto parte da rotina de quem fotografa, e queremos ouvir mais gente do ramo.</p></div>
<div class="grade grade-3">
<div class="cartao cartao-tracejado"><h3>Espaço reservado</h3><p>Depoimento do estúdio-piloto, só se houver vontade e autorização por escrito.</p></div>
<div class="cartao cartao-tracejado"><h3>Espaço reservado</h3><p>Depoimentos de outras fotógrafas, quando existirem.</p></div>
<div class="cartao cartao-tracejado"><h3>Espaço reservado</h3><p>Dados reais do piloto, só quando existirem e forem verificáveis.</p></div>
</div>
</div></section>

<section class="sec sec-claro" id="perguntas" aria-labelledby="t-faq"><div class="wrap">
<div class="sec-cab"><span class="kicker">Perguntas</span><h2 id="t-faq">Perguntas frequentes</h2></div>
<div class="faq">${faq.filter(([p]) => temWa || !p.includes("Quero conhecer primeiro")).map(([p, r]) => html`<details><summary>${p}</summary><p>${r}</p></details>`)}</div>
</div></section>

<section class="sec cta" id="contato" aria-labelledby="t-cta"><div class="wrap">
<h2 id="t-cta">Vamos construir isso com quem fotografa.</h2>
<p class="lead">A Primeira Luz está em construção e em teste com um estúdio-piloto. ${temWa ? "Chame a gente no WhatsApp, conheça o que já funciona e diga o que faria diferença no seu estúdio. Sem compromisso e sem cobrança." : "Conheça o que já funciona e diga o que faria diferença no seu estúdio. Sem compromisso e sem cobrança."}</p>
<div class="acoes">${wa(MSG_WHATSAPP.conhecer, "btn")}</div>
${temWa ? html`<p class="cta-priv">O botão abre uma conversa no seu WhatsApp. Este site não guarda o seu contato.</p>` : ""}
</div></section>
</main>

<footer class="sec sec-claro rodape"><div class="wrap rodape-grade">
<div><a class="marca" href="/apresentacao">Primeira Luz</a><p class="muted">Gestão e galeria privada para fotógrafos de família, gestante e recém-nascido.</p>
<p class="muted">Em teste com um estúdio-piloto.</p></div>
<div><nav class="rodape-links" aria-label="Rodapé"><a href="#beneficios">Benefícios</a><a href="#recursos">Recursos</a><a href="#planos">Planos</a><a href="#perguntas">Perguntas</a><a href="/entrar">Entrar</a>${wa(MSG_WHATSAPP.conhecer, "rodape-wa", "Contato pelo WhatsApp")}</nav>
<div class="tema-rodape">${seletorTema()}</div>
<small>Política de privacidade e termos de uso: em preparação. As fotos e telas deste site são exemplos; nenhuma imagem mostra clientes reais. Primeira Luz é um nome de trabalho.</small></div>
</div></footer>
</body>
</html>
`.valor;
}
