// Gera src/web/assets-landing.ts (telas de exemplo da landing em base64) a partir de src/web/assets/landing/*.jpg.
// As JPG vem de relatorios/redesign/landing/gerar-mockups.mjs (telas reais, dados ficticios). Uso: node src/web/assets/gerar-landing.ts
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const AQUI = import.meta.dirname;
const NOMES = ["inicio", "ficha", "agenda", "mensagem"] as const;

/** largura e altura de um JPEG (marcador SOF). */
function dimensoes(b: Buffer): [number, number] {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error("jpeg invalido");
}

const itens = NOMES.map((n) => {
  const b = readFileSync(join(AQUI, "landing", `${n}.jpg`));
  const [w, h] = dimensoes(b);
  return `  "${n}": { largura: ${w}, altura: ${h}, base64: "${b.toString("base64")}" },`;
}).join("\n");
writeFileSync(join(AQUI, "..", "assets-landing.ts"), `// GERADO por src/web/assets/gerar-landing.ts. Nao edite a mao. Telas reais do painel com dados ficticios da semente.
export const IMAGENS_LANDING: Record<string, { largura: number; altura: number; base64: string }> = {
${itens}
};
`);
