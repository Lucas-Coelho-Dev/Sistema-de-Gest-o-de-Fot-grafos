// Gera src/web/assets-embutidos.ts (fontes em base64 + sprite SVG) a partir de src/web/assets/. Uso: node src/web/assets/gerar-assets.ts
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const AQUI = import.meta.dirname;
export const FONTES = ["InstrumentSans-Variable", "InstrumentSerif-Regular", "InstrumentSerif-Italic"] as const;
/** id no sprite -> arquivo Phosphor Light */
export const ICONES: Record<string, string> = {
  inicio: "house", agenda: "calendar-blank", clientes: "users", financeiro: "currency-circle-dollar", galerias: "images",
  config: "gear", historico: "clock-counter-clockwise", sair: "sign-out", mais: "dots-three", mais1: "plus", buscar: "magnifying-glass",
  aviso: "warning", ok: "check-circle", info: "info", erro: "x-circle", voltar: "arrow-left", esq: "caret-left", dir: "caret-right",
  whatsapp: "whatsapp-logo", escudo: "shield-check", cadeado: "lock-key", camera: "camera", editar: "pencil-simple", usuaria: "user-circle", usuario: "user", tema: "circle-half",
};

export function montar(): string {
  const fontes = FONTES.map((n) => `  "${n}": "${readFileSync(join(AQUI, "fontes", `${n}.woff2`)).toString("base64")}",`).join("\n");
  const simbolos = Object.entries(ICONES).map(([id, arq]) => {
    const svg = readFileSync(join(AQUI, "icones", "light", `${arq}.svg`), "utf8");
    const m = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(svg);
    if (!m) throw new Error(`svg invalido: ${arq}`);
    return `<symbol id="${id}" viewBox="0 0 256 256">${m[1].trim()}</symbol>`;
  }).join("");
  const sprite = `<svg xmlns="http://www.w3.org/2000/svg">${simbolos}</svg>`;
  return `// GERADO por src/web/assets/gerar-assets.ts. Nao edite a mao. Licencas: src/web/assets/LEIA-ME.md
export const FONTES_BASE64: Record<string, string> = {
${fontes}
};
export const SPRITE_ICONES = ${JSON.stringify(sprite)};
`;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  writeFileSync(join(AQUI, "..", "assets-embutidos.ts"), montar());
  console.log("assets-embutidos.ts gerado");
}
