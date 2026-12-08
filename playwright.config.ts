// Suite e2e multiplataforma (TSK-0045). Rodar: npm run test:e2e
// Sobe sozinha o servidor (e2e/servidor.ts) em 127.0.0.1:4331 com banco TEMPORARIO e semente ficticia (nunca o banco do fundador).
import { defineConfig, devices } from "@playwright/test";

export const PORTA = 4331;
export const BASE = `http://127.0.0.1:${PORTA}`;

const perfil = (nome: string, base: string, viewport: { width: number; height: number }, extra: Record<string, unknown> = {}) => ({
  name: nome,
  testIgnore: /consolidar\.spec\.ts/,
  use: { ...devices[base], viewport, ...extra },
});

export const PERFIS = [
  perfil("desktop-chrome-1440", "Desktop Chrome", { width: 1440, height: 900 }),
  perfil("desktop-safari-1440", "Desktop Safari", { width: 1440, height: 900 }),
  perfil("notebook-1280", "Desktop Chrome", { width: 1280, height: 720 }),
  perfil("ipad-820", "iPad (gen 7)", { width: 820, height: 1180 }),
  perfil("ipad-mini-768", "iPad Mini", { width: 768, height: 1024 }),
  perfil("tablet-android-800", "Galaxy Tab S4", { width: 800, height: 1280 }),
  perfil("android-360", "Pixel 5", { width: 360, height: 740 }),
  perfil("pixel-7-412", "Pixel 7", { width: 412, height: 839 }),
  perfil("iphone-13-390", "iPhone 13", { width: 390, height: 844 }),
  // iPhone SE 2/3 (375 x 667): o device "iPhone SE" do Playwright e o modelo antigo de 320 px
  perfil("iphone-se-375", "iPhone 13", { width: 375, height: 667 }),
];

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./.dados/e2e-resultados",
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 3,
  retries: 0,
  reporter: [["list"]],
  globalTeardown: "./e2e/encerrar.ts",
  webServer: {
    command: "node e2e/servidor.ts",
    url: `${BASE}/saude`,
    reuseExistingServer: false,
    timeout: 90_000,
    stdout: "ignore",
  },
  use: { baseURL: BASE, locale: "pt-BR", timezoneId: "America/Sao_Paulo" },
  projects: [
    ...PERFIS,
    { name: "consolidacao", testMatch: /consolidar\.spec\.ts/, dependencies: PERFIS.map((p) => p.name), use: { baseURL: BASE } },
  ],
});
