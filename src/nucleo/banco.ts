// Interface de banco do nucleo. Somente APIs Web: proibido importar modulos do Node aqui.
// Independente do PGlite: na Fase 2 um adaptador Neon implementa a mesma interface.

/** Papel sem privilegio (sem superusuario, sem BYPASSRLS) usado em TODA consulta de dados. */
export const PAPEL_APP = "app_rls";
/** Papel das rotas da cliente da galeria (sem login): so enxerga a propria galeria (RLS por estudio E galeria). */
export const PAPEL_CLIENTE = "app_cliente";
/** Configuracao de sessao lida pelas politicas RLS. */
export const CONFIG_ESTUDIO = "app.estudio_id";
export const CONFIG_GALERIA = "app.galeria_id";

export interface ExecutorSql {
  /** UM comando por chamada, com parametros ($1, $2...); devolve as linhas. */
  consultar<T = Record<string, unknown>>(sql: string, parametros?: unknown[]): Promise<T[]>;
  /** UM comando por chamada (sem linhas de retorno), de preferencia parametrizado. */
  executar(sql: string, parametros?: unknown[]): Promise<void>;
}

/** Executor da transacao privilegiada (so migracoes): alem de ExecutorSql, aceita scripts. */
export interface ExecutorPrivilegiado extends ExecutorSql {
  /** Varios comandos SQL de uma vez (arquivos de migracao). Nunca exposto a codigo de dados. */
  script(sql: string): Promise<void>;
}

export interface Migracao {
  versao: number; // 1, 2, 3... sem lacunas
  nome: string;
  sql: string;
}

export interface Banco {
  /**
   * Unica porta de acesso a dados. Abre transacao, faz SET LOCAL ROLE app_rls e define o estudio
   * ANTES de chamar fn. Se fn lancar erro, a transacao e desfeita.
   */
  comEstudio<T>(estudioId: string, fn: (tx: ExecutorSql) => Promise<T>): Promise<T>;
  /**
   * Rotas da cliente: abre transacao, define app.estudio_id E app.galeria_id e so depois faz SET LOCAL ROLE app_cliente.
   * Se o papel ou qualquer um dos dois GUCs mudar dentro da transacao, o proximo comando lanca erro e a transacao e desfeita.
   */
  comGaleria<T>(estudioId: string, galeriaId: string, fn: (tx: ExecutorSql) => Promise<T>): Promise<T>;
  /**
   * Transacao SEM estudio (estudio_id vazio: a RLS nao mostra nenhuma linha). Existe so para chamar as funcoes
   * SECURITY DEFINER do login (login_buscar, sessao_localizar), que ainda nao sabem o estudio. Mesmo papel app_rls.
   */
  semEstudio<T>(fn: (tx: ExecutorSql) => Promise<T>): Promise<T>;
  /** Unico uso de acesso privilegiado (superusuario): aplicar migracoes. Idempotente. */
  migrar(migracoes: Migracao[]): Promise<{ aplicadas: number[] }>;
  fechar(): Promise<void>;
}

/** Implementado pelos adaptadores; NAO faz parte de Banco (so as migracoes usam). */
export interface AcessoPrivilegiado {
  transacaoPrivilegiada<T>(fn: (tx: ExecutorPrivilegiado) => Promise<T>): Promise<T>;
}

const COMANDOS_PERMITIDOS = new Set(["select", "insert", "update", "delete", "with"]);

const BLOQUEADOS_NO_INICIO = new Set([
  "commit", "rollback", "begin", "start", "end", "abort", "savepoint", "release", "prepare", "execute",
  "deallocate", "do", "discard", "listen", "unlisten", "notify", "load", "alter", "create", "drop",
  "truncate", "grant", "revoke", "copy", "call", "lock", "vacuum", "checkpoint", "reassign", "security",
  "cluster", "reindex",
]);

/**
 * Recusa comandos que mexem em papel, sessao, transacao ou estrutura. E uma TRAVA ADICIONAL (lista de
 * bloqueio): a protecao real e o papel app_rls sem privilegios e, na Fase 2, conexao sem superusuario.
 * Aplicada a todo comando de dados ANTES de enviar ao banco. "Um comando por chamada" e imposto
 * pelo adaptador (protocolo estendido, que recusa varios comandos).
 */
export function validarComandoDeDados(sql: unknown): string {
  if (typeof sql !== "string" || sql.trim() === "") throw new Error("Comando SQL obrigatorio (texto nao vazio)");
  const limpo = removerComentariosELiterais(sql).toLowerCase();
  const recusa = (motivo: string): never => {
    throw new Error(`Comando recusado: ${motivo}. A interface de dados aceita apenas consultas e alteracoes de dados, um comando por chamada.`);
  };
  // LISTA DE PERMITIDOS (DEC-0014): so SELECT/INSERT/UPDATE/DELETE/WITH; ';' fora de literais e recusado.
  if (limpo.includes(";")) recusa("';' fora de texto literal nao e permitido (um comando por chamada, sem texto depois)");
  const inicio = /^[\s(]*([a-z_]+)/.exec(limpo);
  const p1 = inicio?.[1] ?? "";
  if (p1 === "set" || p1 === "reset") recusa(`${p1.toUpperCase()} (papel/sessao) nao e permitido`);
  if (BLOQUEADOS_NO_INICIO.has(p1)) recusa(`${p1.toUpperCase()} (controle de transacao/sessao/estrutura) nao e permitido`);
  if (!COMANDOS_PERMITIDOS.has(p1)) recusa(`o comando deve comecar com SELECT, INSERT, UPDATE, DELETE ou WITH (encontrado: ${p1 || "outro"})`);
  if (/\bu&\s*["']/.test(limpo)) recusa("identificadores/textos com escape Unicode (U&) nao sao permitidos");
  if (/set_config/.test(limpo)) recusa("set_config nao e permitido (a sessao e configurada so pela camada de banco)");
  if (/\bpg_[a-z0-9_]*["\s]*\(/.test(limpo)) recusa("funcoes pg_* de controle nao sao permitidas");
  if (/\bsession\s+authorization\b/.test(limpo)) recusa("SESSION AUTHORIZATION nao e permitido");
  if (/\b(query|cursor|table|schema|database)_to_xml|\bdblink\b|\bxpath_table\b/.test(limpo.replace(/"/g, ""))) {
    recusa("funcoes que executam SQL em texto (query_to_xml, cursor_to_xml e afins) nao sao permitidas");
  }
  return sql;
}

function removerComentariosELiterais(sql: string): string {
  let saida = "";
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const d = sql[i + 1];
    if (c === "-" && d === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      saida += " ";
    } else if (c === "/" && d === "*") {
      let nivel = 1;
      i += 2;
      while (i < sql.length && nivel > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") { nivel++; i += 2; }
        else if (sql[i] === "*" && sql[i + 1] === "/") { nivel--; i += 2; }
        else i++;
      }
      saida += " ";
    } else if (c === "'") {
      // E'...' e U&'...' aceitam \ como escape (\' nao fecha o texto); falha fechada se ficar aberto
      const anterior = i > 0 ? sql[i - 1] : "";
      const escapa = anterior === "e" || anterior === "E" || anterior === "&";
      i++;
      let fechou = false;
      while (i < sql.length) {
        if (escapa && sql[i] === "\\") i += 2;
        else if (sql[i] === "'" && sql[i + 1] === "'") i += 2;
        else if (sql[i] === "'") { i++; fechou = true; break; }
        else i++;
      }
      if (!fechou) throw new Error("Comando recusado: texto entre aspas nao terminado.");
      saida += " '' ";
    } else if (c === "$" && !/[A-Za-z0-9_]/.test(i > 0 ? sql[i - 1] : "")) {
      // texto entre cifroes: $$...$$ ou $tag$...$tag$ ($1 e parametro, nao abre texto)
      const m = /^\$([A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/.exec(sql.slice(i));
      if (!m) { saida += c; i++; continue; }
      const fim = sql.indexOf(m[0], i + m[0].length);
      if (fim < 0) throw new Error("Comando recusado: texto entre cifroes nao terminado.");
      i = fim + m[0].length;
      saida += " '' ";
    } else {
      saida += c;
      i++;
    }
  }
  return saida;
}

export interface OpcoesProtecao {
  /** Papel esperado em current_user apos cada comando (padrao: app_rls). */
  papel?: string;
  /** Valor esperado de app.galeria_id (so papel app_cliente; obrigatorio nele). */
  galeriaId?: string;
}

/**
 * Envolve o executor bruto do adaptador; e o que o codigo de dados recebe em comEstudio/comGaleria.
 * Duas camadas: (1) lista de bloqueio por texto antes de enviar; (2) apos CADA comando, confere que
 * current_user continua sendo o papel esperado (app_rls ou app_cliente), que session_user nao mudou e que
 * app.estudio_id e app.galeria_id nao mudaram; se mudou, lanca erro (o adaptador desfaz a
 * transacao). Nenhuma das duas e a causa raiz (sessao PGlite superusuaria): ver relatorios/seguranca-banco.md.
 */
export function protegerExecutor(bruto: ExecutorSql, estudioId?: string, opcoes: OpcoesProtecao = {}): ExecutorSql {
  const papelEsperado = opcoes.papel ?? PAPEL_APP;
  if (papelEsperado !== PAPEL_APP && papelEsperado !== PAPEL_CLIENTE) throw new Error("papel esperado invalido");
  if (papelEsperado === PAPEL_CLIENTE && (typeof opcoes.galeriaId !== "string" || opcoes.galeriaId === "")) {
    throw new Error("galeriaId obrigatorio para o papel app_cliente");
  }
  let sessaoInicial: string | undefined;
  let estudioEsperado: string | undefined = estudioId;
  let galeriaEsperada: string | undefined = opcoes.galeriaId;
  let galeriaFixada = opcoes.galeriaId !== undefined;
  async function conferir(): Promise<void> {
    const [r] = await bruto.consultar<{ u: string; s: string; e: string | null; g: string | null }>(
      "select current_user as u, session_user as s, current_setting('app.estudio_id', true) as e, current_setting('app.galeria_id', true) as g");
    sessaoInicial ??= r?.s;
    estudioEsperado ??= r?.e ?? undefined;
    if (!galeriaFixada) { galeriaEsperada = r?.g ?? undefined; galeriaFixada = true; }
    if (!r || r.u !== papelEsperado || r.s !== sessaoInicial) {
      throw new Error(`Violacao de isolamento: o papel da sessao mudou (current_user=${r?.u}); transacao abortada.`);
    }
    if ((r.e ?? undefined) !== estudioEsperado) {
      throw new Error("Violacao de isolamento: o estudio da sessao (app.estudio_id) mudou; transacao abortada.");
    }
    if ((r.g ?? undefined) !== galeriaEsperada) {
      throw new Error("Violacao de isolamento: a galeria da sessao (app.galeria_id) mudou; transacao abortada.");
    }
  }
  return {
    consultar: async (sql, parametros) => {
      validarComandoDeDados(sql);
      await conferir(); // fixa session_user antes do primeiro comando
      const linhas = await bruto.consultar(sql, parametros); // sql-dinamico-permitido: ja passou por validarComandoDeDados
      await conferir();
      return linhas as never;
    },
    executar: async (sql, parametros) => {
      validarComandoDeDados(sql);
      await conferir();
      await bruto.executar(sql, parametros); // sql-dinamico-permitido: ja passou por validarComandoDeDados
      await conferir();
    },
  };
}

export function validarEstudioId(estudioId: unknown): string {
  if (typeof estudioId !== "string" || estudioId.trim() === "" || estudioId.length > 200) {
    throw new Error("estudioId obrigatorio (texto nao vazio)");
  }
  return estudioId;
}

export function validarGaleriaId(galeriaId: unknown): string {
  if (typeof galeriaId !== "string" || galeriaId.trim() === "" || galeriaId.length > 200) {
    throw new Error("galeriaId obrigatorio (texto nao vazio)");
  }
  return galeriaId;
}

/** Comandos que todo adaptador deve executar, em ordem, no inicio de comEstudio. */
export async function prepararSessaoDoEstudio(tx: ExecutorSql /* BRUTO: sem a trava */, estudioId: string): Promise<void> {
  // Ordem importa (RSK-0015): o estudio e definido ainda como superusuario; depois o papel perde o EXECUTE
  // de set_config (migracao 0004) e nao consegue mais trocar de estudio dentro de um comando.
  await tx.consultar("select set_config($1, $2, true)", [CONFIG_ESTUDIO, estudioId]);
  await tx.executar("set local role app_rls"); // literal fixo (= PAPEL_APP): exigido pelo teste estatico
}

/** Idem para a cliente: os DOIS GUCs sao definidos ainda como superusuario; so depois o papel muda para app_cliente. */
export async function prepararSessaoDaGaleria(tx: ExecutorSql /* BRUTO: sem a trava */, estudioId: string, galeriaId: string): Promise<void> {
  await tx.consultar("select set_config($1, $2, true)", [CONFIG_ESTUDIO, estudioId]);
  await tx.consultar("select set_config($1, $2, true)", [CONFIG_GALERIA, galeriaId]);
  await tx.executar("set local role app_cliente"); // literal fixo (= PAPEL_CLIENTE): exigido pelo teste estatico
}

async function resumo(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const CRIAR_CONTROLE = `create table if not exists schema_migracoes (
  versao integer primary key,
  nome text not null,
  resumo text not null,
  aplicada_em timestamptz not null default now()
)`;

/** Aplica migracoes pendentes, em ordem, cada uma em sua transacao. Idempotente. */
export async function aplicarMigracoes(
  acesso: AcessoPrivilegiado,
  migracoes: Migracao[],
): Promise<{ aplicadas: number[] }> {
  const ordenadas = [...migracoes].sort((a, b) => a.versao - b.versao);
  ordenadas.forEach((m, i) => {
    if (!Number.isInteger(m.versao) || m.versao !== i + 1) {
      throw new Error(`Migracoes devem ser numeradas 1..N sem lacunas nem repeticao (encontrada versao ${m.versao} na posicao ${i + 1})`);
    }
  });
  await acesso.transacaoPrivilegiada((tx) => tx.script(CRIAR_CONTROLE));
  const feitas = await acesso.transacaoPrivilegiada((tx) =>
    tx.consultar<{ versao: number; resumo: string }>("select versao, resumo from schema_migracoes order by versao"));
  const porVersao = new Map(feitas.map((f) => [Number(f.versao), f.resumo]));
  const aplicadas: number[] = [];
  for (const m of ordenadas) {
    const r = await resumo(m.sql);
    const anterior = porVersao.get(m.versao);
    if (anterior !== undefined) {
      if (anterior !== r) throw new Error(`Migracao ${m.versao} (${m.nome}) foi alterada depois de aplicada`);
      continue;
    }
    await acesso.transacaoPrivilegiada(async (tx) => {
      await tx.script(m.sql);
      await tx.consultar("insert into schema_migracoes(versao, nome, resumo) values ($1, $2, $3)", [m.versao, m.nome, r]);
    });
    aplicadas.push(m.versao);
  }
  return { aplicadas };
}
