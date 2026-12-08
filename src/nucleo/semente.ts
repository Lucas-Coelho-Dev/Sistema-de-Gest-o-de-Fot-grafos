// Semente de dados FICTICIOS (F1-E1-19, regra T6). Somente APIs Web.
// Cria 2 estudios, usuarios, clientes (500 no estudio A) e ensaios, todos com ficticio = true, numa unica transacao.
// Recusa rodar se o banco tiver qualquer dado NAO marcado como ficticio. Nomes claramente ficticios; nenhum CPF.
import { gerarHashSenha } from "./autenticacao.ts";
import type { AcessoPrivilegiado, ExecutorSql } from "./banco.ts";

export const CLIENTES_ESTUDIO_A = 500;
export const CLIENTES_ESTUDIO_B = 12;
export const SENHA_SEMENTE_A = "Senha-Ficticia-A-123";
export const SENHA_SEMENTE_B = "Senha-Ficticia-B-456";
export const EMAIL_SEMENTE_A = "ana.ficticia@exemplo.test";
export const EMAIL_SEMENTE_B = "bia.ficticia@exemplo.test";

const NOMES = ["Ana", "Beatriz", "Camila", "Daniela", "Elisa", "Fernanda", "Gabriela", "Helena", "Isabela", "Julia", "Karina", "Larissa", "Marina", "Natalia", "Olivia", "Patricia", "Renata", "Sabrina", "Tatiana", "Vanessa"];
const SOBRENOMES = ["Exemplo", "Ficticia", "Modelo", "Teste", "Amostra"];
const TIPOS = ["gestante", "recem_nascido", "familia", "datas_comemorativas", "outro"] as const;
const HORAS = ["09:00", "11:00", "14:00", "16:00"];

export type ResultadoSemente =
  | { tipo: "ok"; contagens: Contagens }
  | { tipo: "recusada"; motivo: string }
  | { tipo: "ja_semeado"; contagens: Contagens };
export interface Contagens { estudios: number; usuarios: number; clientes_a: number; clientes_b: number; ensaios_a: number; ensaios_b: number; ficticios: number; nao_ficticios: number }

export async function contarSemente(tx: ExecutorSql, estudioA?: string, estudioB?: string): Promise<Contagens> {
  const [g] = await tx.consultar<{ nao: number; sim: number; estudios: number; usuarios: number }>(
    `select ((select count(*) from estudio where not ficticio) + (select count(*) from usuario where not ficticio) + (select count(*) from cliente where not ficticio) + (select count(*) from ensaio where not ficticio))::int as nao,
            ((select count(*) from estudio where ficticio) + (select count(*) from usuario where ficticio) + (select count(*) from cliente where ficticio) + (select count(*) from ensaio where ficticio))::int as sim,
            (select count(*)::int from estudio where ficticio) as estudios, (select count(*)::int from usuario where ficticio) as usuarios`);
  const doEstudio = async (e?: string) => {
    if (e === undefined) return { c: 0, n: 0 };
    const [r] = await tx.consultar<{ c: number; n: number }>(
      "select (select count(*)::int from cliente where estudio_id = $1 and ficticio) as c, (select count(*)::int from ensaio where estudio_id = $1 and ficticio) as n", [e]);
    return r;
  };
  const a = await doEstudio(estudioA);
  const b = await doEstudio(estudioB);
  return { estudios: g.estudios, usuarios: g.usuarios, clientes_a: a.c, clientes_b: b.c, ensaios_a: a.n, ensaios_b: b.n, ficticios: g.sim, nao_ficticios: g.nao };
}

const dia = (base: Date, n: number) => new Date(base.getTime() + n * 86400000).toISOString().slice(0, 10);
const pad = (n: number, t = 3) => String(n).padStart(t, "0");

/** Nome ficticio unico e deterministico: "Ana Exemplo 001". */
export const nomeFicticio = (i: number) => `${NOMES[i % NOMES.length]} ${SOBRENOMES[Math.floor(i / NOMES.length) % SOBRENOMES.length]} ${pad(i + 1)}`;
/** WhatsApp ficticio no formato do sistema (55 + DDD 11 + 9 + 8 digitos), sequencial. */
export const zapFicticio = (i: number, prefixo = "9000") => `55119${prefixo}${pad(i + 1, 4)}`;

/**
 * Semeia o banco. Idempotente: se ja houver semente e nenhum dado real, nao faz nada. Recusa se houver dado nao ficticio.
 * `hoje` (aaaa-mm-dd, horario de Sao Paulo) define o centro das datas dos ensaios.
 */
export async function semear(acesso: AcessoPrivilegiado, hoje: string, iteracoesSenha?: number): Promise<ResultadoSemente> {
  return acesso.transacaoPrivilegiada(async (tx): Promise<ResultadoSemente> => {
    const [reais] = await tx.consultar<{ estudio: number; usuario: number; cliente: number; ensaio: number }>(
      "select (select count(*)::int from estudio where not ficticio) as estudio, (select count(*)::int from usuario where not ficticio) as usuario, (select count(*)::int from cliente where not ficticio) as cliente, (select count(*)::int from ensaio where not ficticio) as ensaio");
    const achados = Object.entries(reais).filter(([, n]) => n > 0).map(([t, n]) => `${t}: ${n}`);
    if (achados.length > 0) return { tipo: "recusada", motivo: `Ha registros NAO marcados como ficticios (${achados.join(", ")}). A semente so roda em banco vazio ou so com dados ficticios.` };
    const [ja] = await tx.consultar<{ id: string }>("select id from estudio where ficticio and nome = 'Estudio Ficticio A' limit 1");
    if (ja) return { tipo: "ja_semeado", contagens: await contarSemente(tx, ja.id) };

    const base = new Date(`${hoje}T12:00:00Z`);
    const estA = crypto.randomUUID();
    const estB = crypto.randomUUID();
    const hashA = await gerarHashSenha(SENHA_SEMENTE_A, iteracoesSenha);
    const hashB = await gerarHashSenha(SENHA_SEMENTE_B, iteracoesSenha);
    await tx.executar("insert into estudio(id, nome, ficticio) values ($1, 'Estudio Ficticio A', true)", [estA]);
    await tx.executar("insert into estudio(id, nome, ficticio) values ($1, 'Estudio Ficticio B', true)", [estB]);
    const usuA = crypto.randomUUID();
    const usuB = crypto.randomUUID();
    await tx.executar("insert into usuario(id, estudio_id, email, nome, senha_hash, ficticio) values ($1, $2, $3, 'Ana Ficticia', $4, true)", [usuA, estA, EMAIL_SEMENTE_A, hashA]);
    await tx.executar("insert into usuario(id, estudio_id, email, nome, senha_hash, ficticio) values ($1, $2, $3, 'Bia Ficticia', $4, true)", [usuB, estB, EMAIL_SEMENTE_B, hashB]);

    const semearEstudio = async (est: string, usu: string, total: number, prefixo: string, sufixoEmail: string, comEnsaios: number) => {
      const ids: string[] = [];
      for (let i = 0; i < total; i++) {
        const id = crypto.randomUUID();
        ids.push(id);
        await tx.executar(
          "insert into cliente(id, estudio_id, nome, whatsapp, email, tipo_ensaio, ficticio) values ($1, $2, $3, $4, $5, $6, true)",
          [id, est, nomeFicticio(i), zapFicticio(i, prefixo), `cliente${pad(i + 1)}@${sufixoEmail}`, TIPOS[i % TIPOS.length]]);
      }
      // ensaios: ate 4 por dia (horarios fixos, 60 min, sem sobreposicao), de segunda a sabado, a partir de 30 dias antes de hoje
      let n = 0;
      let d = -30;
      while (n < comEnsaios) {
        const data = dia(base, d);
        const diaSemana = new Date(`${data}T12:00:00Z`).getUTCDay();
        if (diaSemana !== 0) {
          for (const hora of HORAS) {
            if (n >= comEnsaios) break;
            const futuro = d >= 0;
            const status = futuro ? (n % 3 === 0 ? "aguardando_sinal" : "confirmado") : (n % 11 === 0 ? "cancelado" : n % 13 === 0 ? "faltou" : "realizado");
            const externo = hora === "09:00" || hora === "14:00" ? n % 5 === 0 : false;
            const inicio = new Date(`${data}T${hora}:00-03:00`).toISOString();
            const fim = new Date(new Date(inicio).getTime() + 3600000).toISOString();
            const cli = ids[n % ids.length];
            const [r] = await tx.consultar<{ id: string }>(
              "insert into ensaio(estudio_id, cliente_id, tipo, inicio, fim, duracao_min, local_tipo, endereco, status, ficticio) values ($1, $2, $3, $4::timestamptz, $5::timestamptz, 60, $6, $7, $8, true) returning id",
              [est, cli, TIPOS[n % TIPOS.length], inicio, fim, externo ? "externo" : "estudio", externo ? "Rua Ficticia, 100 (endereco ficticio)" : null, status]);
            await tx.executar("insert into ensaio_status_historico(estudio_id, ensaio_id, status, registrado_por) values ($1, $2, 'aguardando_sinal', $3)", [est, r.id, usu]);
            if (status !== "aguardando_sinal") await tx.executar("insert into ensaio_status_historico(estudio_id, ensaio_id, status, registrado_por) values ($1, $2, $3, $4)", [est, r.id, status, usu]);
            n++;
          }
        }
        d++;
      }
    };
    await semearEstudio(estA, usuA, CLIENTES_ESTUDIO_A, "9000", "exemplo.test", 200);
    await semearEstudio(estB, usuB, CLIENTES_ESTUDIO_B, "8000", "exemplo.test", 12);
    return { tipo: "ok", contagens: await contarSemente(tx, estA, estB) };
  });
}
