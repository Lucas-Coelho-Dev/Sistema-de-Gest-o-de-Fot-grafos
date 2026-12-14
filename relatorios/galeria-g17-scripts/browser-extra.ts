import { chromium, iniciarServidorReal, pararServidor, semente, gerarFotos, comExifGps, BASE, APPDIR, DADOS } from "./rot1.ts";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";
console.log(semente().split("\n")[0]);
await iniciarServidorReal();
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }); const F = await ctx.newPage();
await F.goto(`${BASE}/entrar`); await F.fill("#email", "ana.ficticia@exemplo.test"); await F.fill("#senha", "Senha-Ficticia-A-123"); await Promise.all([F.waitForURL(/\/inicio/), F.click("button[type=submit]")]);
await F.goto(`${BASE}/galerias/nova`); await F.selectOption("#ensaio", { index: 2 }); await F.getByRole("button", { name: "Continuar" }).click(); await F.getByRole("button", { name: "Criar galeria" }).click();
await F.waitForURL(/\/galerias\/[0-9a-f-]{36}(\?.*)?$/); const galeria = F.url().replace(/\?.*$/, "");
const fotos = await gerarFotos(b, 11, 3000, 2000);
fotos[0] = { nome: "IMG_COM_GPS.jpg", buffer: comExifGps(fotos[0].buffer) };
await F.setInputFiles("#envio-arquivos", fotos.map((f) => ({ name: f.nome, mimeType: "image/jpeg", buffer: f.buffer })));
await F.waitForFunction(() => /11 de 11 fotos enviadas/.test(document.querySelector("#envio-resumo")?.textContent ?? ""), null, { timeout: 120000 });
console.log("resumo:", (await F.locator("#envio-resumo").innerText()).trim());
await b.close(); await pararServidor();
// le o banco e os arquivos gravados (servidor parado)
const { BancoPGlite } = await import(`file:///${APPDIR}/src/adaptadores/local/banco-pglite.ts`);
const { inspecionarJpeg } = await import(`file:///${APPDIR}/src/nucleo/jpeg.ts`);
const { JS_ENVIO_PROC } = await import(`file:///${APPDIR}/src/web/envio-js.ts`);
const banco = await BancoPGlite.abrir(`${DADOS}/banco`);
const objs = await banco.transacaoPrivilegiada((tx: any) => tx.consultar("select o.id, o.variante, f.nome_exibicao as nome, f.semente_marca as semente, o.bytes from objeto o join foto f on f.id = o.foto_id where f.galeria_id = $1 and o.estado = 'gravado' order by f.ordem", [galeria.split("/").pop()]));
const temTexto = (buf: Buffer, t: string) => buf.toString("latin1").toLowerCase().includes(t.toLowerCase());
const saida: string[] = []; let ruins = 0; let altaComExif = 0; let n = 0;
for (const o of objs) {
  const p = `${DADOS}/objetos/${o.id.slice(0, 2)}/${o.id}.bin`; if (!existsSync(p)) { saida.push(`FALTA arquivo ${o.variante}`); ruins++; continue; }
  const buf = readFileSync(p); n++;
  if (o.variante === "alta") { if (temTexto(buf, "Exif") || temTexto(buf, "GPS")) altaComExif++; continue; }
  const ins = inspecionarJpeg(new Uint8Array(buf));
  if (!ins.ok || temTexto(buf, "Exif") || temTexto(buf, "GPS") || temTexto(buf, "http://ns.adobe.com/xap")) { ruins++; saida.push(`${o.nome} ${o.variante}: ${ins.ok ? "contem Exif/GPS/XMP" : "invalido " + ins.motivo}`); }
}
console.log(`F7 (navegador real): ${objs.length} objetos gravados; previas/miniaturas com Exif/GPS/XMP ou invalidas: ${ruins}; a alta de IMG_COM_GPS.jpg/altas com Exif preservado: ${altaComExif}; ${saida.join(" | ")}`);
const dimensoes = objs.filter((o: any) => o.variante !== "alta").map((o: any) => { const ins = inspecionarJpeg(new Uint8Array(readFileSync(`${DADOS}/objetos/${o.id.slice(0, 2)}/${o.id}.bin`))); return ins.ok ? Math.max(ins.largura, ins.altura) : -1; });
console.log(`maior lado: previas ${Math.max(...objs.filter((o: any) => o.variante === "previa").map((o: any) => dimensoes[objs.filter((x: any) => x.variante !== "alta").indexOf(o)]))} px (limite 2048); bytes maiores: previa ${Math.max(...objs.filter((o: any) => o.variante === "previa").map((o: any) => Number(o.bytes)))}, miniatura ${Math.max(...objs.filter((o: any) => o.variante === "miniatura").map((o: any) => Number(o.bytes)))}`);
// F12: posicao da marca pelas sementes reais gravadas (11 aqui + 40 do roteiro) e 200 rodadas de 10 sementes aleatorias
const ctxVm: any = { Math, performance, console }; const alvo = vm.createContext(ctxVm); ctxVm.self = alvo; vm.runInContext(JS_ENVIO_PROC, alvo); const P = ctxVm.PrimeiraLuzEnvio;
const chave = (s: number) => { const p = P.parametrosMarca(s, 2048, 1365, 420, 40); return `${Math.round(p.dx)}|${Math.round(p.dy)}|${Math.round((p.angulo * 180) / Math.PI * 2)}`; };
const sem11 = objs.filter((o: any) => o.variante === "previa").map((o: any) => Number(o.semente));
console.log(`F12: sementes reais gravadas pelo navegador (11 fotos): ${sem11.length}; posicoes distintas: ${new Set(sem11.map(chave)).size} de ${sem11.length}`);
let minimo = 99; for (let r = 0; r < 200; r++) { const s = Array.from({ length: 10 }, () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] & 0x7fffffff; }); minimo = Math.min(minimo, new Set(s.map(chave)).size); }
console.log(`F12: 200 rodadas de 10 sementes aleatorias: minimo de posicoes distintas = ${minimo} (criterio >= 8)`);
await banco.fechar(); process.exit(0);
