// Teste estatico (TSK-0035, DEC-0013): todo .executar(...) / .consultar(...) em app/src deve receber como SQL um
// texto LITERAL fixo (aspas simples/duplas ou template sem ${...}); valores vao so como parametros ($1, $2...).
// Excecao explicita e rara: comentario "sql-dinamico-permitido: motivo" na mesma linha ou na linha anterior.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export interface Violacao { linha: number; motivo: string; trecho: string }

/** Troca comentarios por espacos (mantem posicoes), respeitando textos entre aspas e templates. */
function apagarComentarios(f: string, mascararTextos = false): string {
  let o = "";
  let i = 0;
  while (i < f.length) {
    const c = f[i];
    if (c === "/" && f[i + 1] === "/") { while (i < f.length && f[i] !== "\n") { o += " "; i++; } }
    else if (c === "/" && f[i + 1] === "*") {
      while (i < f.length && !(f[i] === "*" && f[i + 1] === "/")) { o += f[i] === "\n" ? "\n" : " "; i++; }
      o += "  "; i += 2;
    } else if (c === '"' || c === "'" || c === "`") {
      o += c; i++;
      while (i < f.length && f[i] !== c) {
        if (f[i] === "\\") { o += mascararTextos ? "  " : f[i] + (f[i + 1] ?? ""); i += 2; continue; }
        o += mascararTextos && f[i] !== "\n" ? " " : f[i]; i++;
      }
      o += f[i] ?? ""; i++;
    } else { o += c; i++; }
  }
  return o;
}

/** Analisa o texto de um arquivo fonte e devolve as chamadas cujo SQL nao e literal fixo. */
export function analisarFonte(fonte: string): Violacao[] {
  const limpo = apagarComentarios(fonte);
  const mascara = apagarComentarios(fonte, true); // textos entre aspas viram espacos: acha so chamadas reais
  const linhasOriginais = fonte.split("\n");
  const violacoes: Violacao[] = [];
  const chamada = /\.\s*(executar|consultar)\b/g;
  let m: RegExpExecArray | null;
  while ((m = chamada.exec(mascara))) {
    let i = m.index + m[0].length;
    const pular = () => { while (i < limpo.length && /\s/.test(limpo[i])) i++; };
    pular();
    if (limpo[i] === "<") { // argumentos de tipo: <...> (ignora "=>")
      let nivel = 0;
      for (; i < limpo.length; i++) {
        if (limpo[i] === "<") nivel++;
        else if (limpo[i] === ">" && limpo[i - 1] !== "=") { nivel--; if (nivel === 0) { i++; break; } }
      }
      pular();
    }
    if (limpo[i] !== "(") continue; // nao e chamada (ex.: referencia a propriedade)
    i++;
    pular();
    const linha = limpo.slice(0, m.index).split("\n").length;
    const trecho = linhasOriginais[linha - 1]?.trim() ?? "";
    const permitido = /sql-dinamico-permitido:\s*\S/.test(linhasOriginais[linha - 1] ?? "") ||
      /sql-dinamico-permitido:\s*\S/.test(linhasOriginais[linha - 2] ?? "");
    if (permitido) continue;
    const q = limpo[i];
    let motivo: string | undefined;
    if (q === '"' || q === "'" || q === "`") {
      let j = i + 1;
      while (j < limpo.length && limpo[j] !== q) { if (limpo[j] === "\\") j++; j++; }
      const corpo = limpo.slice(i + 1, j);
      j++;
      while (j < limpo.length && /\s/.test(limpo[j])) j++;
      if (q === "`" && corpo.includes("${")) motivo = "template com ${...}";
      else if (limpo[j] !== "," && limpo[j] !== ")") motivo = "texto seguido de operador (concatenacao ou expressao)";
    } else {
      motivo = "SQL nao e um texto literal (variavel ou expressao)";
    }
    if (motivo) violacoes.push({ linha, motivo, trecho });
  }
  return violacoes;
}

function arquivosDe(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivosDe(caminho);
    return /\.(ts|js|mjs)$/.test(nome) ? [caminho] : [];
  });
}

test("codigo atual em app/src: todo SQL de executar/consultar e literal fixo", () => {
  const raiz = join(import.meta.dirname, "..", "src");
  const arquivos = arquivosDe(raiz);
  assert.ok(arquivos.length > 0, "nenhum arquivo varrido");
  const todas: string[] = [];
  for (const arq of arquivos) {
    for (const v of analisarFonte(readFileSync(arq, "utf8"))) {
      todas.push(`${relative(raiz, arq)}:${v.linha} ${v.motivo} -> ${v.trecho}`);
    }
  }
  assert.deepEqual(todas, [], "SQL montado com texto dinamico (use parametros $1, $2...):\n" + todas.join("\n"));
});

test("meta-teste: o analisador pega o arquivo proposital de SQL concatenado", () => {
  const exemplo = readFileSync(join(import.meta.dirname, "fixtures", "sql-concatenado.exemplo.txt"), "utf8");
  const v = analisarFonte(exemplo);
  assert.equal(v.length, 5, JSON.stringify(v));
  const motivos = v.map((x) => x.motivo).join(" | ");
  assert.match(motivos, /template com \$\{/);
  assert.match(motivos, /concatenacao/);
  assert.match(motivos, /variavel/);
});

test("meta-teste: literais fixos, genericos, comentarios e a marca de excecao nao geram falso positivo", () => {
  const ok = [
    'await tx.consultar("select 1");',
    "await tx.executar('insert into t(a) values ($1)', [x]);",
    "await tx.consultar<{ a: number }>(`select a\n from t where b = $1`, [b]);",
    "await tx.consultar<Array<() => void>>(\"select 1\");",
    "// await tx.consultar(\"select \" + x);",
    "/* tx.executar(sql) */ const t = 1;",
    "const s = 'tx.consultar(sql)';",
    "await bruto.consultar(sql); // sql-dinamico-permitido: validado antes",
    "// sql-dinamico-permitido: validado antes\nawait bruto.executar(sql);",
  ];
  for (const f of ok) assert.deepEqual(analisarFonte(f), [], f);
  const ruins = [
    "await tx.consultar(`select * from t where id = '${id}'`);",
    'await tx.executar("delete from t where id = " + id);',
    "await tx.consultar(sql);",
    "await tx.consultar<T>(montar(id));",
    'await tx.executar("a" + "b");',
  ];
  for (const f of ruins) assert.equal(analisarFonte(f).length, 1, f);
});
