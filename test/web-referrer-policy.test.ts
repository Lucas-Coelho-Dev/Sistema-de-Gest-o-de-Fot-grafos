import { test } from "node:test";
import assert from "node:assert/strict";
import { CABECALHOS_HTML, origemConfere } from "../src/web/seguranca.ts";

// Regressao do aceite da E1: com "referrer-policy: no-referrer" o navegador envia
// "Origin: null" no POST de formulario e o login era recusado com "Origem nao permitida".
test("referrer-policy das paginas nao pode ser no-referrer (Chrome manda Origin: null)", () => {
  assert.equal(CABECALHOS_HTML["referrer-policy"], "same-origin");
});

test("POST de formulario com Origin do proprio site e aceito; Origin null e recusado", () => {
  const porta = 4320;
  const pedido = (origin: string) =>
    new Request(`http://127.0.0.1:${porta}/entrar`, { method: "POST", headers: { origin } });
  assert.equal(origemConfere(pedido(`http://127.0.0.1:${porta}`), porta), true);
  assert.equal(origemConfere(pedido("null"), porta), false);
});
