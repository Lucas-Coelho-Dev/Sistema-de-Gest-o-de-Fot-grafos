// Meta-verificacao do esquema: toda tabela de dados do schema public deve ter estudio_id (NOT NULL),
// RLS habilitada E forcada e ao menos uma politica. Excecoes explicitas e minimas.
import type { AcessoPrivilegiado } from "./banco.ts";

/** Tabelas sem estudio_id: "estudio" e a propria raiz (chave = id); schema_migracoes e controle sem acesso do app. */
export const EXCECOES_ESQUEMA: Record<string, "raiz" | "controle"> = {
  estudio: "raiz",
  schema_migracoes: "controle",
};

/** Tabelas do escopo da galeria SEM coluna galeria_id (a propria galeria: a chave e "id"). */
export const RAIZES_DE_GALERIA = ["galeria"];

interface PoliticaCliente { nome: string; qual: string | null; chk: string | null; permissiva: boolean }

interface LinhaTabela {
  tabela: string;
  rls: boolean;
  forcada: boolean;
  politicas: number;
  coluna_estudio: boolean;
  coluna_estudio_nula: boolean;
  coluna_galeria: boolean;
  politicas_cliente: string; // JSON: politicas que valem para app_cliente (TO app_cliente ou PUBLIC)
}

/** Devolve a lista de problemas (vazia = esquema conforme). Roda no acesso privilegiado (so testes/migracao). */
export async function auditarEsquema(acesso: AcessoPrivilegiado): Promise<string[]> {
  const linhas = await acesso.transacaoPrivilegiada((tx) => tx.consultar<LinhaTabela>(`
    select c.relname as tabela, c.relrowsecurity as rls, c.relforcerowsecurity as forcada,
      (select count(*)::int from pg_policy p where p.polrelid = c.oid) as politicas,
      exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'estudio_id' and a.attnum > 0 and not a.attisdropped) as coluna_estudio,
      coalesce((select not a.attnotnull from pg_attribute a where a.attrelid = c.oid and a.attname = 'estudio_id' and a.attnum > 0 and not a.attisdropped), false) as coluna_estudio_nula,
      exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'galeria_id' and a.attnum > 0 and not a.attisdropped) as coluna_galeria,
      coalesce((select json_agg(json_build_object('nome', p.polname, 'qual', pg_get_expr(p.polqual, p.polrelid),
          'chk', pg_get_expr(p.polwithcheck, p.polrelid), 'permissiva', p.polpermissive))::text
        from pg_policy p
        where p.polrelid = c.oid
          and (p.polroles = '{0}'::oid[] or exists (select 1 from pg_roles r where r.rolname = 'app_cliente' and r.oid = any (p.polroles)))), '[]') as politicas_cliente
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
    // Galeria (G01, QA item 4): tabela com galeria_id (ou a propria galeria) exige politica PARA app_cliente e TODA politica
    // permissiva que valha para app_cliente (inclusive as sem "TO", que valem para PUBLIC) precisa citar estudio_id E galeria_id.
    if (t.coluna_galeria || RAIZES_DE_GALERIA.includes(t.tabela)) {
      const pol = (JSON.parse(t.politicas_cliente) as PoliticaCliente[]).filter((p) => p.permissiva);
      if (pol.length === 0) problemas.push(`${t.tabela}: tabela de galeria sem politica para app_cliente`);
      for (const p of pol) {
        const texto = `${p.qual ?? ""} ${p.chk ?? ""}`;
        if (!texto.includes("app.estudio_id") || !texto.includes("app.galeria_id")) {
          problemas.push(`${t.tabela}: politica ${p.nome} (vale para app_cliente) nao exige app.estudio_id E app.galeria_id`);
        }
      }
    }
  }
  return problemas;
}
