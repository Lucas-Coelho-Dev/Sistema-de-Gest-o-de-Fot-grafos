// Consolida os resultados dos perfis (rodam antes, por dependencia): paridade de acoes contra o desktop e matriz geral.
import { test, expect } from "@playwright/test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PERFIS } from "../playwright.config.ts";

const DADOS = join(import.meta.dirname, "..", "relatorios", "redesign", "multiplataforma", "dados");
const BASE_PERFIL = "desktop-chrome-1440";
type Tela = { sw: number; iw: number; ok: boolean; acoes: Record<string, string[]>; menorAlvoPx: number | null; alvosPequenos: number };
type Dado = { perfil: string; telas: Record<string, Tela>; erros: string[]; foco: { ok: boolean } | null; menuMais: { aberto: boolean; destinos?: string[] } };

test("paridade: cada perfil tem exatamente os mesmos links, botoes e formularios do desktop; matriz sem rolagem horizontal", () => {
  const arquivos = readdirSync(DADOS).filter((f) => f.endsWith(".json") && f !== "matriz.json");
  const dados = Object.fromEntries(arquivos.map((f) => { const d = JSON.parse(readFileSync(join(DADOS, f), "utf8")) as Dado; return [d.perfil, d]; }));
  expect(Object.keys(dados).sort(), "todos os perfis rodaram").toEqual(PERFIS.map((p) => p.name).sort());
  const base = dados[BASE_PERFIL];
  const telas = Object.keys(base.telas);
  expect(telas.length).toBe(21); // landing + login + 14 do painel + 5 da galeria (G03/G06)

  const matriz: Record<string, Record<string, { rolagem: string; paridade: string }>> = {};
  let diferencas = 0, medidas = 0, semRolagem = 0, comparacoes = 0;
  const detalhes: string[] = [];
  for (const [nome, d] of Object.entries(dados)) {
    matriz[nome] = {};
    for (const tela of telas) {
      const t = d.telas[tela], b = base.telas[tela];
      expect(t, `${nome}/${tela} medida`).toBeTruthy();
      medidas++; if (t.sw <= t.iw) semRolagem++;
      const falta: string[] = [];
      for (const campo of ["links", "botoes", "formularios", "soon"]) {
        // Paginacao do historico depende de QUANTOS eventos existem quando o perfil roda (cada login gera eventos): dado, nao interface.
        const sem = (l: string[]) => l.filter((v) => !/^\/auditoria\?pagina=\d+$/.test(v) && !(tela === "historico" && /^\/galerias\/[0-9a-f-]{36}$/.test(v))) // links de eventos da galeria tambem sao dado, nao interface;
        const x = new Set(sem(t.acoes[campo])), y = new Set(sem(b.acoes[campo]));
        for (const v of y) if (!x.has(v)) falta.push(`${campo} sem '${v}'`);
        for (const v of x) if (!y.has(v)) falta.push(`${campo} a mais '${v}'`);
      }
      comparacoes++;
      if (falta.length) { diferencas++; detalhes.push(`${nome}/${tela}: ${falta.join("; ")}`); }
      matriz[nome][tela] = { rolagem: `${t.sw}/${t.iw}`, paridade: falta.length ? "DIFERE" : "igual" };
    }
  }
  writeFileSync(join(DADOS, "matriz.json"), JSON.stringify({
    base: BASE_PERFIL, perfis: Object.keys(dados), telas, medidas, semRolagem, comparacoes, diferencas, detalhes, matriz,
    alvosPequenos: Object.fromEntries(Object.entries(dados).map(([n, d]) => [n, Object.values(d.telas).reduce((s, t) => s + t.alvosPequenos, 0)])),
    errosPorPerfil: Object.fromEntries(Object.entries(dados).map(([n, d]) => [n, d.erros.length])),
    foco: Object.fromEntries(Object.entries(dados).map(([n, d]) => [n, d.foco])),
    menuMais: Object.fromEntries(Object.entries(dados).map(([n, d]) => [n, d.menuMais])),
  }, null, 2));
  expect(detalhes, "diferencas de acoes contra o desktop").toEqual([]);
  expect(semRolagem, "medidas sem rolagem horizontal").toBe(medidas);
});
