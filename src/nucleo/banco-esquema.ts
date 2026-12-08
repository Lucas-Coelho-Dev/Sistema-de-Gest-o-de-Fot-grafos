// Meta-verificacao do esquema: toda tabela de dados do schema public deve ter estudio_id (NOT NULL),
// RLS habilitada E forcada e ao menos uma politica. Excecoes explicitas e minimas.
import type { AcessoPrivilegiado } from "./banco.ts";

/** Tabelas sem estudio_id: "estudio" e a propria raiz (chave = id); schema_migracoes e controle sem acesso do app. */
export const EXCECOES_ESQUEMA: Record<string, "raiz" | "controle"> = {
  estudio: "raiz",
  schema_migracoes: "controle",
};

interface LinhaTabela {
  tabela: string;
  rls: boolean;
  forcada: boolean;
  politicas: number;
  coluna_estudio: boolean;
  coluna_estudio_nula: boolean;
}

/** Devolve a lista de problemas (vazia = esquema conforme). Roda no acesso privilegiado (so testes/migracao). */
export async function auditarEsquema(acesso: AcessoPrivilegiado): Promise<string[]> {
  const linhas = await acesso.transacaoPrivilegiada((tx) => tx.consultar<LinhaTabela>(`
    select c.relname as tabela, c.relrowsecurity as rls, c.relforcerowsecurity as forcada,
      (select count(*)::int from pg_policy p where p.polrelid = c.oid) as politicas,
      exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'estudio_id' and a.attnum > 0 and not a.attisdropped) as coluna_estudio,
      coalesce((select not a.attnotnull from pg_attribute a where a.attrelid = c.oid and a.attname = 'estudio_id' and a.attnum > 0 and not a.attisdropped), false) as coluna_estudio_nula
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname`));
  const problemas: string[] = [];
  for (const t of linhas) {
    const excecao = EXCECOES_ESQUEMA[t.tabela];
    if (excecao === "controle") continue;
    if (!excecao) {
      if (!t.coluna_estudio) problemas.push(`${t.tabela}: sem coluna estudio_id`);
      else if (t.coluna_estudio_nula) problemas.push(`${t.tabela}: estudio_id deve ser NOT NULL`);
    }
    if (!t.rls) problemas.push(`${t.tabela}: RLS nao habilitada`);
    if (!t.forcada) problemas.push(`${t.tabela}: RLS nao forcada (FORCE ROW LEVEL SECURITY)`);
    if (t.politicas === 0) problemas.push(`${t.tabela}: sem nenhuma politica RLS`);
  }
  return problemas;
}
