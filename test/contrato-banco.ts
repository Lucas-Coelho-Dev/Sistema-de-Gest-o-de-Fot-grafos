// Bateria de contrato: qualquer adaptador de Banco (PGlite hoje, Neon na Fase 2) deve passar.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Banco, Migracao } from "../src/nucleo/banco.ts";

export const MIGRACOES_TESTE: Migracao[] = [
  { versao: 1, nome: "papel", sql: `do $$ begin if not exists (select 1 from pg_roles where rolname='app_rls') then create role app_rls nologin nosuperuser nobypassrls; end if; end $$; grant usage on schema public to app_rls;` },
  { versao: 2, nome: "cliente", sql: `
    create table cliente (id serial primary key, estudio_id text not null, nome text not null);
    alter table cliente enable row level security;
    alter table cliente force row level security;
    create policy iso on cliente using (estudio_id = current_setting('app.estudio_id', true))
      with check (estudio_id = current_setting('app.estudio_id', true));
    grant select, insert, update, delete on cliente to app_rls;
    grant usage on sequence cliente_id_seq to app_rls;` },
];

export function contratoBanco(nome: string, criar: () => Promise<Banco>) {
  test(`contrato ${nome}: migracoes idempotentes e numeradas`, async () => {
    const banco = await criar();
    try {
      assert.deepEqual((await banco.migrar(MIGRACOES_TESTE)).aplicadas, [1, 2]);
      assert.deepEqual((await banco.migrar(MIGRACOES_TESTE)).aplicadas, [], "segunda execucao nao aplica nada");
      await assert.rejects(banco.migrar([MIGRACOES_TESTE[1]]), /sem lacunas/);
      await assert.rejects(banco.migrar([{ ...MIGRACOES_TESTE[0], sql: "select 1" }, MIGRACOES_TESTE[1]]), /alterada/);
    } finally { await banco.fechar(); }
  });

  test(`contrato ${nome}: transacao sempre como app_rls, sem privilegio, com estudio definido`, async () => {
    const banco = await criar();
    try {
      await banco.migrar(MIGRACOES_TESTE);
      const info = await banco.comEstudio("A", async (tx) => (await tx.consultar<any>(
        `select current_user as u, current_setting('app.estudio_id', true) as e,
                (select rolsuper from pg_roles where rolname = current_user) as su,
                (select rolbypassrls from pg_roles where rolname = current_user) as bp`))[0]);
      assert.deepEqual(info, { u: "app_rls", e: "A", su: false, bp: false });
      // acesso privilegiado nao existe pela interface: tabela de controle fica fora do alcance
      await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar("select * from schema_migracoes")), /permission denied|permiss/i);
      // o papel nao vaza para a proxima transacao
      const outra = await banco.comEstudio("B", async (tx) => (await tx.consultar<any>("select current_setting('app.estudio_id', true) as e"))[0].e);
      assert.equal(outra, "B");
    } finally { await banco.fechar(); }
  });

  test(`contrato ${nome}: estudio invalido e recusado antes de qualquer consulta`, async () => {
    const banco = await criar();
    try {
      await banco.migrar(MIGRACOES_TESTE);
      let chamou = false;
      for (const ruim of ["", "   ", undefined, null, 5] as unknown[]) {
        await assert.rejects(banco.comEstudio(ruim as string, async () => { chamou = true; }), /estudioId/);
      }
      assert.equal(chamou, false);
    } finally { await banco.fechar(); }
  });

  test(`contrato ${nome}: isolamento por RLS e rollback em erro`, async () => {
    const banco = await criar();
    try {
      await banco.migrar(MIGRACOES_TESTE);
      await banco.comEstudio("A", (tx) => tx.executar("insert into cliente(estudio_id, nome) values ('A','Ana'),('A','Bia')"));
      await banco.comEstudio("B", (tx) => tx.consultar("insert into cliente(estudio_id, nome) values ($1,$2)", ["B", "Caio"]));
      const veB = await banco.comEstudio("A", async (tx) => (await tx.consultar("select * from cliente where estudio_id = 'B'")).length);
      assert.equal(veB, 0);
      assert.equal((await banco.comEstudio("A", (tx) => tx.consultar("select * from cliente"))).length, 2);
      await assert.rejects(banco.comEstudio("A", (tx) => tx.executar("insert into cliente(estudio_id, nome) values ('B','Intruso')")), /row-level security/);
      // erro dentro da transacao desfaz tudo
      await assert.rejects(banco.comEstudio("A", async (tx) => {
        await tx.executar("insert into cliente(estudio_id, nome) values ('A','Fantasma')");
        throw new Error("falha proposital");
      }), /falha proposital/);
      const nomes = (await banco.comEstudio("A", (tx) => tx.consultar<{ nome: string }>("select nome from cliente"))).map((r) => r.nome).sort();
      assert.deepEqual(nomes, ["Ana", "Bia"]);
    } finally { await banco.fechar(); }
  });
}
