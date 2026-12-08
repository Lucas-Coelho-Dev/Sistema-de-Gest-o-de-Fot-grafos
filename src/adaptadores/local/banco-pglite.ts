// Adaptador PGlite (Fase 1, local) da interface Banco. Sem caminho: banco em memoria.
import { PGlite } from "@electric-sql/pglite";
import {
  aplicarMigracoes, PAPEL_CLIENTE, prepararSessaoDaGaleria, prepararSessaoDoEstudio, protegerExecutor, validarEstudioId, validarGaleriaId,
  type AcessoPrivilegiado, type Banco, type ExecutorPrivilegiado, type ExecutorSql, type Migracao,
} from "../../nucleo/banco.ts";

// query() do PGlite usa o protocolo estendido (Parse/Bind/Execute): o PostgreSQL recusa varios
// comandos na mesma chamada ("cannot insert multiple commands into a prepared statement").
// exec() usa o protocolo simples (varios comandos): so no executor privilegiado, para migracoes.
function executorDe(tx: { query: PGlite["query"]; exec: PGlite["exec"] }): ExecutorPrivilegiado {
  return {
    async consultar<T>(sql: string, parametros?: unknown[]) {
      return (await tx.query<T>(sql, parametros ?? [])).rows;
    },
    async executar(sql: string, parametros?: unknown[]) {
      await tx.query(sql, parametros ?? []);
    },
    async script(sql: string) {
      await tx.exec(sql);
    },
  };
}

export class BancoPGlite implements Banco, AcessoPrivilegiado {
  private readonly db: PGlite;
  private constructor(db: PGlite) {
    this.db = db;
  }

  static async abrir(caminho?: string): Promise<BancoPGlite> {
    const db = caminho ? new PGlite(caminho) : new PGlite();
    await db.waitReady;
    return new BancoPGlite(db);
  }

  async comEstudio<T>(estudioId: string, fn: (tx: ExecutorSql) => Promise<T>): Promise<T> {
    const id = validarEstudioId(estudioId);
    return this.db.transaction(async (t) => {
      const bruto = executorDe(t as never);
      await prepararSessaoDoEstudio(bruto, id);
      return fn(protegerExecutor(bruto, id)); // codigo de dados nunca recebe o executor bruto
    });
  }

  async comGaleria<T>(estudioId: string, galeriaId: string, fn: (tx: ExecutorSql) => Promise<T>): Promise<T> {
    const e = validarEstudioId(estudioId);
    const g = validarGaleriaId(galeriaId);
    return this.db.transaction(async (t) => {
      const bruto = executorDe(t as never);
      await prepararSessaoDaGaleria(bruto, e, g);
      return fn(protegerExecutor(bruto, e, { papel: PAPEL_CLIENTE, galeriaId: g }));
    });
  }

  async semEstudio<T>(fn: (tx: ExecutorSql) => Promise<T>): Promise<T> {
    return this.db.transaction(async (t) => {
      const bruto = executorDe(t as never);
      await prepararSessaoDoEstudio(bruto, ""); // estudio vazio: nenhuma linha visivel pela RLS
      return fn(protegerExecutor(bruto, ""));
    });
  }

  async transacaoPrivilegiada<T>(fn: (tx: ExecutorPrivilegiado) => Promise<T>): Promise<T> {
    return this.db.transaction(async (t) => fn(executorDe(t as never)));
  }

  migrar(migracoes: Migracao[]) {
    return aplicarMigracoes(this, migracoes);
  }

  async fechar(): Promise<void> {
    await this.db.close();
  }
}
