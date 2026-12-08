// Autenticacao (US-E1-01): hash de senha, sessao, bloqueio. Somente APIs Web (crypto.subtle): proibido node: aqui.
import type { Banco, ExecutorSql } from "./banco.ts";

export interface OpcoesAuth {
  /** Iteracoes do PBKDF2-SHA256 para NOVOS hashes. Hashes antigos guardam as proprias iteracoes. */
  iteracoes: number;
  /** Erros seguidos que bloqueiam a conta. */
  maxTentativas: number;
  bloqueioMinutos: number;
  /** Tempo sem uso ate a sessao expirar (deslizante). */
  inatividadeMinutos: number;
  /** Teto absoluto da sessao, mesmo com uso continuo. */
  sessaoMaxHoras: number;
}

/**
 * 600.000 iteracoes: valor minimo recomendado pelo OWASP Password Storage Cheat Sheet para PBKDF2-HMAC-SHA256
 * (https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Valor conhecido pelo
 * desenvolvedor; a pagina NAO foi reconsultada nesta sessao (sem acesso a rede): conferir antes do piloto real.
 * No Workers Free (10 ms de CPU, RSK-0011) esse numero pode nao caber: por isso e configuravel.
 */
export const ITERACOES_PADRAO = 600_000;

export const PADROES_AUTH: OpcoesAuth = {
  iteracoes: ITERACOES_PADRAO,
  maxTentativas: 5,
  bloqueioMinutos: 15,
  inatividadeMinutos: 30,
  sessaoMaxHoras: 12,
};

const PREFIXO = "pbkdf2-sha256";
const ITERACOES_MAXIMAS = 10_000_000; // evita DoS por hash adulterado no banco

const paraBase64Url = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function deBase64Url(t: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(t)) throw new Error("base64url invalido");
  const bin = atob(t.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function derivar(senha: string, sal: Uint8Array, iteracoes: number): Promise<Uint8Array> {
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal as BufferSource, iterations: iteracoes }, chave, 256);
  return new Uint8Array(bits);
}

/** Comparacao em tempo constante (mesmo numero de passos, sem saida antecipada). */
export function iguaisEmTempoConstante(a: Uint8Array, b: Uint8Array): boolean {
  let diferenca = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diferenca |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diferenca === 0;
}

/** Formato: pbkdf2-sha256$iteracoes$sal$hash (base64url). Sal aleatorio de 16 bytes por senha. */
export async function gerarHashSenha(senha: string, iteracoes: number = ITERACOES_PADRAO): Promise<string> {
  if (typeof senha !== "string" || senha.length === 0) throw new Error("senha obrigatoria");
  if (!Number.isInteger(iteracoes) || iteracoes < 1 || iteracoes > ITERACOES_MAXIMAS) throw new Error("iteracoes invalidas");
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const h = await derivar(senha, sal, iteracoes);
  return `${PREFIXO}$${iteracoes}$${paraBase64Url(sal)}$${paraBase64Url(h)}`;
}

export async function verificarSenha(senha: string, armazenado: string): Promise<boolean> {
  const partes = typeof armazenado === "string" ? armazenado.split("$") : [];
  if (partes.length !== 4 || partes[0] !== PREFIXO) return false;
  const iteracoes = Number(partes[1]);
  if (!Number.isInteger(iteracoes) || iteracoes < 1 || iteracoes > ITERACOES_MAXIMAS) return false;
  try {
    const esperado = deBase64Url(partes[3]);
    const obtido = await derivar(senha, deBase64Url(partes[2]), iteracoes);
    return iguaisEmTempoConstante(obtido, esperado);
  } catch { return false; }
}

/** Token de sessao: 32 bytes aleatorios (256 bits), base64url (43 caracteres). */
export function gerarToken(): string {
  return paraBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}
export const TOKEN_VALIDO = /^[A-Za-z0-9_-]{43}$/;

/** O banco guarda so o SHA-256 do token (token tem alta entropia: nao precisa de hash lento). */
export async function resumoToken(token: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function normalizarEmail(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const e = email.trim().toLowerCase();
  return e.length > 0 && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

export const SENHA_MAXIMA = 1024; // evita DoS por senha gigante

export type ResultadoLogin = { ok: true; token: string; estudioId: string; usuarioId: string } | { ok: false };

export type EstadoSessao =
  | { estado: "ativa"; usuarioId: string; estudioId: string; usuarioNome: string; estudioNome: string }
  | { estado: "expirada" }
  | { estado: "invalida" };

const ms = (min: number) => min * 60_000;

export class Autenticacao {
  readonly opcoes: OpcoesAuth;
  private falso?: Promise<string>;
  private readonly banco: Banco;
  private readonly agora: () => Date;

  constructor(banco: Banco, opcoes: Partial<OpcoesAuth> = {}, agora: () => Date = () => new Date()) {
    this.banco = banco;
    this.agora = agora;
    this.opcoes = { ...PADROES_AUTH, ...opcoes };
  }

  /** Hash de uma senha aleatoria: gasta o mesmo tempo quando o e-mail nao existe (mesma resposta em tempo semelhante). */
  private hashFalso(): Promise<string> {
    this.falso ??= gerarHashSenha(paraBase64Url(crypto.getRandomValues(new Uint8Array(16))), this.opcoes.iteracoes);
    return this.falso;
  }

  private async auditar(tx: ExecutorSql, estudioId: string, usuarioId: string | null, acao: string, detalhes: Record<string, unknown> = {}): Promise<void> {
    await tx.executar(
      "insert into auditoria(estudio_id, usuario_id, acao, entidade, entidade_id, detalhes, criado_em) values ($1, $2, $3, 'usuario', $2, $4::jsonb, $5::timestamptz)",
      [estudioId, usuarioId, acao, JSON.stringify(detalhes), this.agora().toISOString()],
    );
  }

  async login(emailBruto: unknown, senha: unknown): Promise<ResultadoLogin> {
    const falha: ResultadoLogin = { ok: false };
    const email = normalizarEmail(emailBruto);
    const senhaOk = typeof senha === "string" && senha.length > 0 && senha.length <= SENHA_MAXIMA;
    const texto = senhaOk ? (senha as string) : "x";
    const u = email
      ? (await this.banco.semEstudio((tx) => tx.consultar<{ usuario_id: string; estudio_id: string; senha_hash: string; ativo: boolean; bloqueado_ate: Date | null }>(
        "select usuario_id, estudio_id, senha_hash, ativo, bloqueado_ate from login_buscar($1)", [email])))[0]
      : undefined;
    // sempre gasta uma derivacao de senha, exista ou nao o e-mail (e mesmo se bloqueado)
    const certo = await verificarSenha(texto, u ? u.senha_hash : await this.hashFalso());
    if (!u) return falha;
    const agora = this.agora();
    const bloqueado = u.bloqueado_ate !== null && new Date(u.bloqueado_ate) > agora;
    if (bloqueado) {
      await this.banco.comEstudio(u.estudio_id, (tx) => this.auditar(tx, u.estudio_id, u.usuario_id, "login_recusado_bloqueio"));
      return falha;
    }
    if (!certo || !senhaOk || !u.ativo) {
      await this.banco.comEstudio(u.estudio_id, async (tx) => {
        // incremento atomico; ao atingir o limite grava o bloqueio e zera o contador
        const [r] = await tx.consultar<{ bloqueado_ate: Date | null }>(
          `update usuario set
             tentativas_falhas = case when tentativas_falhas + 1 >= $2 then 0 else tentativas_falhas + 1 end,
             bloqueado_ate = case when tentativas_falhas + 1 >= $2 then $3::timestamptz else bloqueado_ate end
           where id = $1 returning bloqueado_ate`,
          [u.usuario_id, this.opcoes.maxTentativas, new Date(agora.getTime() + ms(this.opcoes.bloqueioMinutos)).toISOString()]);
        const agoraBloqueou = !!r?.bloqueado_ate && new Date(r.bloqueado_ate) > agora;
        await this.auditar(tx, u.estudio_id, u.usuario_id, agoraBloqueou ? "login_bloqueado" : "login_falha",
          agoraBloqueou ? { bloqueado_ate: new Date(r!.bloqueado_ate as Date).toISOString() } : {});
      });
      return falha;
    }
    const token = gerarToken();
    const id = await resumoToken(token);
    await this.banco.comEstudio(u.estudio_id, async (tx) => {
      await tx.executar("update usuario set tentativas_falhas = 0, bloqueado_ate = null where id = $1", [u.usuario_id]);
      await tx.executar(
        "insert into sessao(id, estudio_id, usuario_id, criada_em, ultimo_uso, expira_em) values ($1, $2, $3, $4::timestamptz, $4::timestamptz, $5::timestamptz)",
        [id, u.estudio_id, u.usuario_id, agora.toISOString(), new Date(agora.getTime() + ms(this.opcoes.inatividadeMinutos)).toISOString()]);
      await this.auditar(tx, u.estudio_id, u.usuario_id, "login_ok");
    });
    return { ok: true, token, estudioId: u.estudio_id, usuarioId: u.usuario_id };
  }

  private async localizar(token: string): Promise<{ id: string; usuarioId: string; estudioId: string } | null> {
    if (typeof token !== "string" || !TOKEN_VALIDO.test(token)) return null;
    const id = await resumoToken(token);
    const [l] = await this.banco.semEstudio((tx) => tx.consultar<{ usuario_id: string; estudio_id: string }>(
      "select usuario_id, estudio_id from sessao_localizar($1)", [id]));
    return l ? { id, usuarioId: l.usuario_id, estudioId: l.estudio_id } : null;
  }

  /** Valida a sessao e renova a expiracao por inatividade (deslizante, limitada ao teto absoluto). */
  async sessao(token: string | null | undefined): Promise<EstadoSessao> {
    const l = token ? await this.localizar(token) : null;
    if (!l) return { estado: "invalida" };
    const agora = this.agora();
    return this.banco.comEstudio(l.estudioId, async (tx) => {
      const [s] = await tx.consultar<{ criada_em: Date; expira_em: Date; ativo: boolean; usuario_nome: string; estudio_nome: string }>(
        `select s.criada_em, s.expira_em, u.ativo, u.nome as usuario_nome, e.nome as estudio_nome
           from sessao s
           join usuario u on u.estudio_id = s.estudio_id and u.id = s.usuario_id
           join estudio e on e.id = s.estudio_id
          where s.id = $1`, [l.id]);
      if (!s) return { estado: "invalida" } as EstadoSessao;
      const teto = new Date(s.criada_em).getTime() + this.opcoes.sessaoMaxHoras * 3_600_000;
      if (!s.ativo || new Date(s.expira_em) <= agora || teto <= agora.getTime()) {
        await tx.executar("delete from sessao where id = $1", [l.id]);
        await this.auditar(tx, l.estudioId, l.usuarioId, "sessao_expirada");
        return { estado: "expirada" } as EstadoSessao;
      }
      const novaExpiracao = Math.min(agora.getTime() + ms(this.opcoes.inatividadeMinutos), teto);
      await tx.executar("update sessao set ultimo_uso = $2::timestamptz, expira_em = $3::timestamptz where id = $1",
        [l.id, agora.toISOString(), new Date(novaExpiracao).toISOString()]);
      return { estado: "ativa", usuarioId: l.usuarioId, estudioId: l.estudioId, usuarioNome: s.usuario_nome, estudioNome: s.estudio_nome } as EstadoSessao;
    });
  }

  /** Logout: remove a sessao no banco (o token deixa de valer na hora). */
  async sair(token: string | null | undefined): Promise<void> {
    const l = token ? await this.localizar(token) : null;
    if (!l) return;
    await this.banco.comEstudio(l.estudioId, async (tx) => {
      await tx.executar("delete from sessao where id = $1", [l.id]);
      await this.auditar(tx, l.estudioId, l.usuarioId, "logout");
    });
  }

  // ---- cadastro para semente/testes (a tela de cadastro nao existe no MVP) ----
  async criarEstudio(nome: string): Promise<string> {
    const id = crypto.randomUUID();
    await this.banco.comEstudio(id, (tx) => tx.executar("insert into estudio(id, nome) values ($1, $2)", [id, nome]));
    return id;
  }

  async criarUsuario(estudioId: string, d: { email: string; nome: string; senha: string }): Promise<string> {
    const email = normalizarEmail(d.email);
    if (!email) throw new Error("e-mail invalido");
    if (typeof d.senha !== "string" || d.senha.length < 10 || d.senha.length > SENHA_MAXIMA) throw new Error("senha deve ter de 10 a 1024 caracteres");
    const hash = await gerarHashSenha(d.senha, this.opcoes.iteracoes);
    const [r] = await this.banco.comEstudio(estudioId, (tx) => tx.consultar<{ id: string }>(
      "insert into usuario(estudio_id, email, nome, senha_hash) values ($1, $2, $3, $4) returning id", [estudioId, email, d.nome, hash]));
    return r.id;
  }
}
