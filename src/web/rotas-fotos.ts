// API de envio de fotos do painel (G05, TSK-0057). So a fotografa logada; estudio SEMPRE o da sessao.
//   GET  /galerias/<g>/fotos                          lista (JSON) com miniaturas assinadas
//   POST /galerias/<g>/fotos                          reserva a cota e cria a foto com 3 objetos (JSON)
//   PUT  /galerias/<g>/fotos/<f>/<alta|previa|miniatura>   corpo = o JPEG (fluxo); bytes contados pelo FLUXO REAL
//   POST /galerias/<g>/fotos/<f>/concluir             foto 'pronta' (so com os 3 gravados)
//   POST /galerias/<g>/fotos/<f>/falhar               desistencia: libera a reserva e apaga o que foi gravado
//   POST /galerias/<g>/fotos/<f>/substituir-alta      (G12) reserva a cota da alta editada (corpo {bytes}); a alta antiga segue valendo
//   PUT  /galerias/<g>/fotos/<f>/alta-nova            (G12) corpo = o JPEG editado; ao terminar, a troca e feita numa transacao so (cota atualizada)
//   POST /galerias/<g>/fotos/<f>/cancelar-substituicao (G12) desiste: devolve so a reserva
//   POST /galerias/<g>/fotos/<f>/excluir              (G13) exclui a foto (devolve a cota) e apaga os arquivos
// Validacao no servidor (plano galeria.md secao 11 item 6): assinatura JPEG, marcadores varridos (sem APP1/Exif/GPS), EOI, dimensoes
// lidas do SOF, teto de bytes por variante; gravacao em arquivo temporario e criacao exclusiva (armazenamento).
import type { Configuracao } from "../nucleo/config.ts";
import { ErroArmazenamento } from "../nucleo/armazenamento.ts";
import { excluirComTentativas } from "../nucleo/orfaos.ts";
import { casar } from "./registro-rotas.ts";
import {
  LADO_MAXIMO_MINIATURA, LADO_MAXIMO_PREVIA, MINIATURA_MAX_BYTES, PREVIA_MAX_BYTES, VARIANTES_ENVIO,
  cancelarSubstituicaoAlta, concluirFoto, concluirSubstituicaoAlta, excluirFoto, falharFoto, localizarObjetoEnvio, localizarSubstituicao, registrarGravacao,
  reservarFoto, reservarSubstituicaoAlta, type VarianteEnvio,
} from "../nucleo/fotos.ts";
import { listarFotosTx } from "../nucleo/galerias.ts";
import { MENSAGEM_JPEG, inspecionarJpeg, validadorFluxoJpeg } from "../nucleo/jpeg.ts";
import { assinadorDaFotografa } from "./links-pagina.ts";
import { ehJson, jsonErro, jsonResp } from "./respostas.ts";
import { exigirSessao, lerFormulario, redirecionar, textoSimples } from "./rotas-auth.ts";
import { origemConfere } from "./seguranca.ts";

const LIMITE_CORPO_JSON = 8192;

async function lerJson(request: Request): Promise<unknown | undefined> {
  if (!ehJson(request)) return undefined;
  const texto = await request.text();
  if (texto.length > LIMITE_CORPO_JSON) return undefined;
  try { return JSON.parse(texto === "" ? "{}" : texto); } catch { return undefined; }
}

/** Le o corpo ate `limite` bytes CONTANDO PELO FLUXO (nao pelo Content-Length). Passou do limite: cancela e devolve null. */
async function lerAteLimite(corpo: ReadableStream<Uint8Array>, limite: number): Promise<Uint8Array | null> {
  const leitor = corpo.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.length;
    if (total > limite) { await leitor.cancel().catch(() => {}); return null; }
    partes.push(value);
  }
  const saida = new Uint8Array(total);
  let o = 0;
  for (const p of partes) { saida.set(p, o); o += p.length; }
  return saida;
}

const umaParte = (b: Uint8Array) => new ReadableStream<Uint8Array>({ start(c) { c.enqueue(b); c.close(); } });
class ErroJpegFluxo extends Error {}

export async function rotaFotos(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const m = casar("fotos", url.pathname);
  if (!m) return null;
  const banco = config.banco;
  if (!banco) return null;
  const metodo = request.method;
  if (metodo !== "GET" && metodo !== "POST" && metodo !== "PUT") return textoSimples(405, "Metodo nao permitido.");
  if (metodo !== "GET" && !origemConfere(request, config.porta)) return textoSimples(403, "Origem nao permitida.");
  const g0 = await exigirSessao(request, config);
  if ("resposta" in g0) return jsonErro(401, "sem_sessao", "Sua sessão terminou. Entre de novo para continuar.");
  const s = g0.sessao;
  const [, galeriaId, fotoId, acao] = m;
  const naoEncontrada = () => jsonErro(404, "nao_encontrada", "Não encontrado.");
  const arq = config.arquivos;

  // ---- /galerias/<g>/fotos ----
  if (!fotoId) {
    if (metodo === "PUT") return textoSimples(405, "Metodo nao permitido.");
    if (metodo === "GET") {
      const dados = await banco.comEstudio(s.estudioId, async (tx) => {
        const [gal] = await tx.consultar<{ id: string; limite_previas: number }>("select id, limite_previas from galeria where id = $1", [galeriaId]);
        return gal ? { gal, fotos: await listarFotosTx(tx, galeriaId, false) } : null;
      });
      if (!dados) return naoEncontrada();
      const assinar = await assinadorDaFotografa(request, config, s.estudioId, galeriaId, "fotografa");
      const fotos = [];
      for (const f of dados.fotos) fotos.push({ id: f.id, ordem: f.ordem, nome: f.nome_exibicao, largura: f.largura, altura: f.altura, estado: f.estado, miniatura: assinar && f.miniatura_id && f.estado === "pronta" ? await assinar(f.miniatura_id, "miniatura") : null });
      return jsonResp(200, { limite: dados.gal.limite_previas, fotos });
    }
    const corpo = await lerJson(request);
    if (corpo === undefined) return jsonErro(400, "pedido_invalido", "Pedido inválido (envie JSON).");
    const r = await reservarFoto(banco, s.estudioId, galeriaId, corpo, arq?.armazenamento);
    if (!r.ok) return jsonErro(r.status, r.erro, r.mensagem);
    return jsonResp(201, { foto: { id: r.fotoId }, objetos: r.objetos });
  }

  // ---- /galerias/<g>/fotos/<f>/concluir | falhar ----
  if (acao === "concluir" || acao === "falhar") {
    if (metodo !== "POST") return textoSimples(405, "Metodo nao permitido.");
    if (acao === "falhar") {
      const ok = await falharFoto(banco, s.estudioId, galeriaId, fotoId, arq?.armazenamento);
      return ok ? jsonResp(200, { ok: true }) : naoEncontrada();
    }
    const r = await concluirFoto(banco, s.estudioId, galeriaId, fotoId);
    if (r.tipo === "nao_encontrada") return naoEncontrada();
    if (r.tipo === "incompleta") return jsonErro(409, "incompleta", `Faltam arquivos desta foto: ${r.faltam.join(", ")}.`);
    return jsonResp(200, { ok: true, prontas: r.prontas });
  }

  // ---- G12/G13: substituir a alta, cancelar a substituicao, excluir a foto ----
  if (acao === "substituir-alta" || acao === "cancelar-substituicao" || acao === "excluir") {
    if (metodo !== "POST") return textoSimples(405, "Metodo nao permitido.");
    if (acao === "substituir-alta") {
      const corpo = await lerJson(request);
      if (corpo === undefined) return jsonErro(400, "pedido_invalido", "Pedido inválido (envie JSON).");
      const r = await reservarSubstituicaoAlta(banco, s.estudioId, galeriaId, fotoId, corpo);
      if (!r.ok) return jsonErro(r.status, r.erro, r.mensagem);
      return jsonResp(201, { objeto: { id: r.objetoId, bytes: r.bytes } });
    }
    if (acao === "cancelar-substituicao") {
      const ok = await cancelarSubstituicaoAlta(banco, s.estudioId, galeriaId, fotoId, arq?.armazenamento);
      return ok ? jsonResp(200, { ok: true }) : naoEncontrada();
    }
    // Confirmacao explicita (TSK-0072): formulario do painel = campo confirmar=sim (caixa marcada); JSON = {"confirmar": true}. Sem ela, nada e apagado.
    const formulario = (request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded");
    let confirmado = false;
    if (formulario) { const f = await lerFormulario(request); confirmado = f?.get("confirmar") === "sim"; }
    else { const corpo = await lerJson(request); confirmado = typeof corpo === "object" && corpo !== null && (corpo as { confirmar?: unknown }).confirmar === true; }
    const r = await excluirFoto(banco, s.estudioId, s.usuarioId, galeriaId, fotoId, confirmado, arq?.armazenamento);
    if (r.tipo === "nao_encontrada") return naoEncontrada();
    if (r.tipo === "ja_excluida") return formulario ? redirecionar(`/galerias/${galeriaId}/entrega?erro=foto-ja-excluida`) : jsonErro(409, "ja_excluida", "Esta foto já foi excluída.");
    if (r.tipo === "sem_confirmacao") return formulario ? redirecionar(`/galerias/${galeriaId}/entrega?erro=foto-sem-confirmacao`) : jsonErro(400, "confirmacao_necessaria", "Confirme a exclusão da foto: ela não pode ser recuperada.");
    return formulario ? redirecionar(`/galerias/${galeriaId}/entrega?ok=foto-excluida`) : jsonResp(200, { ok: true, bytes_liberados: r.bytesLiberados });
  }

  // ---- PUT /galerias/<g>/fotos/<f>/<variante> (ou alta-nova, a alta editada que substitui a atual) ----
  if (metodo !== "PUT") return textoSimples(405, "Metodo nao permitido.");
  if (!arq) return jsonErro(503, "sem_armazenamento", "O armazenamento de fotos não está configurado neste servidor.");
  const substituta = acao === "alta-nova";
  const variante = (substituta ? "alta" : acao) as VarianteEnvio;
  if (!VARIANTES_ENVIO.includes(variante)) return naoEncontrada();
  if ((request.headers.get("content-type") ?? "").toLowerCase().split(";")[0].trim() !== "image/jpeg") return jsonErro(415, "tipo_invalido", "Envie o arquivo como image/jpeg.");
  if (!request.body) return jsonErro(400, "sem_corpo", "O envio veio vazio.");

  const objeto = await banco.comEstudio(s.estudioId, (tx) => (substituta ? localizarSubstituicao(tx, galeriaId, fotoId) : localizarObjetoEnvio(tx, galeriaId, fotoId, variante))); // outro estudio/galeria: null
  if (!objeto) return naoEncontrada();
  if (objeto.galeria_estado === "encerrada" || objeto.foto_estado !== (substituta ? "pronta" : "enviando")) return jsonErro(409, "foto_nao_aceita_envio", "Esta foto não está mais aguardando arquivos.");
  if (objeto.estado !== "reservado") return jsonErro(409, "ja_enviado", "Este arquivo já foi enviado.");
  const reservado = Number(objeto.bytes_reservados);
  const limiteVariante = variante === "previa" ? PREVIA_MAX_BYTES : variante === "miniatura" ? MINIATURA_MAX_BYTES : reservado;
  const teto = Math.min(reservado, limiteVariante);
  // atalho barato (nao e a protecao): Content-Length declarado acima do reservado ja nem comeca
  const declarado = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declarado) && declarado > teto) return jsonErro(413, "acima_do_reservado", "O arquivo é maior do que o tamanho reservado para ele.");
  await arq.armazenamento.reservar(objeto.objeto_id, reservado);

  let fluxo: ReadableStream<Uint8Array>;
  if (variante === "alta") {
    // a alta passa pelo fluxo sem ficar na memoria (LIMITE CONHECIDO: so a assinatura FF D8 FF e o EOI final sao conferidos, nao a estrutura interna; a alta so e entregue a cliente apos a liberacao manual e nao e exibida no navegador); assinatura no inicio e marcador de fim (EOI) no fim, conferidos pelo proprio fluxo
    const v = validadorFluxoJpeg();
    fluxo = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(parte, c) {
        v.examinar(parte);
        if (v.assinaturaInvalida()) { c.error(new ErroJpegFluxo("assinatura")); return; }
        c.enqueue(parte);
      },
      flush(c) { if (!v.concluir()) c.error(new ErroJpegFluxo(v.assinaturaOk() ? "sem_eoi" : "assinatura")); },
    }));
  } else {
    const bytes = await lerAteLimite(request.body, teto);
    if (!bytes) return jsonErro(413, "acima_do_reservado", variante === "previa" ? "A prévia passou do limite de 0,6 MB." : "A miniatura passou do limite de 60 KB.");
    const insp = inspecionarJpeg(bytes);
    if (!insp.ok) return jsonErro(422, `jpeg_${insp.motivo}`, MENSAGEM_JPEG[insp.motivo]);
    const maior = Math.max(insp.largura, insp.altura);
    if (variante === "previa") {
      if (maior > LADO_MAXIMO_PREVIA) return jsonErro(422, "previa_dimensoes", `A prévia tem ${maior} pixels no lado maior; o máximo é ${LADO_MAXIMO_PREVIA}.`);
      if (insp.largura !== objeto.foto_largura || insp.altura !== objeto.foto_altura) return jsonErro(422, "previa_dimensoes", "As dimensões da prévia não conferem com as declaradas.");
    } else if (maior > LADO_MAXIMO_MINIATURA) {
      return jsonErro(422, "miniatura_dimensoes", `A miniatura tem ${maior} pixels no lado maior; o máximo é ${LADO_MAXIMO_MINIATURA}.`);
    }
    fluxo = umaParte(bytes);
  }

  let gravou = false;
  try {
    const r = await arq.armazenamento.gravar(objeto.objeto_id, fluxo);
    gravou = true;
    if (substituta) {
      const troca = await concluirSubstituicaoAlta(banco, s.estudioId, s.usuarioId, objeto.objeto_id, r.bytes, r.sha256);
      if (!troca) { await excluirComTentativas(arq.armazenamento, objeto.objeto_id); return jsonErro(409, "substituicao_cancelada", "A substituição foi cancelada durante o envio."); }
      await excluirComTentativas(arq.armazenamento, troca.antigoId); // a alta antiga ja nao vale no banco; o arquivo sai do disco
      return jsonResp(200, { ok: true, bytes: r.bytes });
    }
    const registrado = await registrarGravacao(banco, s.estudioId, objeto.objeto_id, r.bytes, r.sha256);
    if (!registrado) {
      // falhar() ou a varredura de 2 h marcaram o objeto 'excluido' durante este PUT: o arquivo recem-gravado e orfao e e apagado
      await excluirComTentativas(arq.armazenamento, objeto.objeto_id);
      return jsonErro(409, "ja_enviado", "Este arquivo já foi enviado.");
    }
    return jsonResp(200, { ok: true, bytes: r.bytes });
  } catch (e) {
    // gravar() ja concluiu mas o registro falhou: o arquivo nao tem dono no banco, entao nao pode ficar no disco
    if (gravou) await arq.armazenamento.excluir(objeto.objeto_id).catch(() => false);
    if (e instanceof ErroJpegFluxo) return jsonErro(422, `jpeg_${e.message}`, e.message === "assinatura" ? MENSAGEM_JPEG.assinatura : MENSAGEM_JPEG.sem_eoi);
    if (e instanceof ErroArmazenamento) {
      if (e.codigo === "limite_excedido") return jsonErro(413, "acima_do_reservado", "O arquivo passou do tamanho reservado e foi cortado. Nada foi guardado.");
      if (e.codigo === "ja_existe") return jsonErro(409, "ja_enviado", "Este arquivo já foi enviado.");
      return jsonErro(400, e.codigo, "O armazenamento recusou o arquivo.");
    }
    // envio interrompido (conexao caiu): nada gravado, a reserva continua valida para tentar de novo
    return jsonErro(400, "envio_interrompido", "O envio foi interrompido. Tente de novo.");
  }
}

