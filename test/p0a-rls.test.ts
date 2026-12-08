import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("P0-A: RLS forcada funciona no PGlite com papel sem privilegio", () => {
  const r = spawnSync(process.execPath, ["provas/p0a-rls.ts"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /RESULTADO: FUNCIONA/);
});
