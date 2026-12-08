import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { request, type Server } from "node:http";
import { networkInterfaces } from "node:os";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { iniciarServidor } from "../src/adaptadores/local/servidor.ts";
import { CHAVE_TESTE } from "./chave-teste.ts";

const PORTA = 43210;
let servidor: Server;

before(async () => { servidor = await iniciarServidor(PORTA, { arquivosChave: CHAVE_TESTE }); });
after(() => new Promise<void>((r) => servidor.close(() => r())));

function pedir(host: string, hostHeader?: string): Promise<{ status: number; corpo: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host, port: PORTA, path: "/saude", headers: hostHeader ? { host: hostHeader } : {}, timeout: 3000, agent: false }, (res) => {
      let corpo = "";
      res.on("data", (d) => (corpo += d));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, corpo }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

test("escuta somente em 127.0.0.1", () => {
  const a = servidor.address();
  assert.ok(a && typeof a === "object");
  assert.equal(a.address, "127.0.0.1");
});

test("responde em 127.0.0.1", async () => {
  const r = await pedir("127.0.0.1");
  assert.equal(r.status, 200);
  assert.equal(r.corpo, "ok");
});

test("recusa Host estranho", async () => {
  for (const h of ["evil.example.com", `evil.example.com:${PORTA}`, `192.168.0.10:${PORTA}`, `0.0.0.0:${PORTA}`]) {
    const r = await pedir("127.0.0.1", h);
    assert.equal(r.status, 421, `Host ${h}`);
  }
});

test("recusa acesso pelo IP da rede (T5)", async (t) => {
  const ips = Object.values(networkInterfaces()).flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i!.address);
  if (ips.length === 0) { t.skip("maquina sem IP de rede externo"); return; }
  for (const ip of ips) {
    await assert.rejects(pedir(ip), undefined, `IP ${ip} deveria ser recusado`);
  }
});

test(".dados/ e arquivo de segredos locais no .gitignore", () => {
  const gi = readFileSync(join(import.meta.dirname, "..", ".gitignore"), "utf8").split(/\r?\n/);
  assert.ok(gi.some((l) => l.startsWith(".dados/")));
  assert.ok(gi.includes("." + "env"));
});
