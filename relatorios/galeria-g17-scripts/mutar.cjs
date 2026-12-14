// aplica um mutante na COPIA (mut/app), nunca no app original
const fs = require("fs"); const path = require("path");
const RAIZ = "<scratchpad>/g17/mut/app";
const ORIG = "<app>";
const alvos = { arquivos: "src/web/arquivos.ts", api: "src/web/rotas-cliente-api.ts", m20: "migracoes/0020_papel_cliente.sql", m23: "migracoes/0023_teto_sessoes_trava_galeria.sql", capi: "src/nucleo/galeria-cliente-api.ts" };
function restaurar() { for (const f of Object.values(alvos)) fs.copyFileSync(path.join(ORIG, f), path.join(RAIZ, f)); }
function troca(arq, de, para, vezes = 1) { const p = path.join(RAIZ, alvos[arq]); let t = fs.readFileSync(p, "utf8"); if (!t.includes(de)) throw new Error("trecho nao encontrado: " + de.slice(0, 60)); t = t.replace(de, para); fs.writeFileSync(p, t); }
const m = process.argv[2];
restaurar();
if (m === "M0") {}
else if (m === "M1") { const p = path.join(RAIZ, alvos.arquivos); let t = fs.readFileSync(p, "utf8"); const re = /  if \(!\(await vinculoConfere\(config\.arquivos!\.chaves, dados, sessaoId\)\)\) return null;\r?\n(  return config\.banco!\.comGaleria\()/; if (!re.test(t)) throw new Error("M1: trecho nao achado"); fs.writeFileSync(p, t.replace(re, "$1")); }
else if (m === "M2") troca("m20", "and (objeto.variante <> 'alta' or f.entregue)))", "))");
else if (m === "M3") troca("api", "    if (!origemConfere(request, config.porta)) return erro(403, \"origem_nao_permitida\", \"Origem não permitida.\");\n", "");
else if (m === "M5") troca("m23", "if v_tent >= c_max_tentativas then", "if v_tent >= 100 then");
else if (m === "M6") troca("capi", "from foto f where f.galeria_id = $1 order by f.ordem, f.id limit 1000`, [s.galeriaId]);", "from foto f where true order by f.ordem, f.id limit 1000`, []);");
else if (m === "M7") { troca("capi", "from foto f where f.galeria_id = $1 order by f.ordem, f.id limit 1000`, [s.galeriaId]);", "from foto f where true order by f.ordem, f.id limit 1000`, []);"); troca("m20", "    and galeria_id = current_setting('app.galeria_id', true)\n    and estado = 'pronta'", "    and estado = 'pronta'"); }
else if (m === "M8") { troca("capi", "from foto f where f.galeria_id = $1 order by f.ordem, f.id limit 1000`, [s.galeriaId]);", "from foto f where true order by f.ordem, f.id limit 1000`, []);"); troca("m20", "    and galeria_id = current_setting('app.galeria_id', true)\n    and estado = 'pronta'", "    and estado = 'pronta'"); troca("m20", "    and galeria_id = current_setting('app.galeria_id', true)\n    and estado = 'gravado'", "    and estado = 'gravado'"); }
else if (m === "M9") { troca("capi", "from foto f where f.galeria_id = $1 order by f.ordem, f.id limit 1000`, [s.galeriaId]);", "from foto f where true order by f.ordem, f.id limit 1000`, []);"); troca("m20", "    and galeria_id = current_setting('app.galeria_id', true)\n    and estado = 'pronta'", "    and estado = 'pronta'"); troca("m20", "    and galeria_id = current_setting('app.galeria_id', true)\n    and estado = 'gravado'", "    and estado = 'gravado'"); troca("m20", "    and id = current_setting('app.galeria_id', true)\n    and estado = 'publicada');", "    and estado = 'publicada');"); }
else throw new Error("mutante desconhecido " + m);
console.log("mutante", m, "aplicado na copia");
