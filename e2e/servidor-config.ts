import { tmpdir } from "node:os";
import { join } from "node:path";
export const PORTA_E2E = 4331;
export const PASTA_BANCO_E2E = join(tmpdir(), "e2e-fotografos-banco");
/** Fotos do e2e (lote de 40 x ~25 MB): apagadas no inicio e no fim da suite. */
export const PASTA_OBJETOS_E2E = join(tmpdir(), "e2e-fotografos-objetos");
