import { tmpdir } from "node:os";
import { join } from "node:path";
export const PORTA_E2E = 4331;
export const PASTA_BANCO_E2E = join(tmpdir(), "e2e-fotografos-banco");
