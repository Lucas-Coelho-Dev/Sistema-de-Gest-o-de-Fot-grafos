// Arquivos orfaos (TSK-0072, item 2). Somente APIs Web.
// Depois do commit que marca o objeto como 'excluido', o arquivo e apagado do armazenamento; se essa exclusao falhar, o arquivo ficaria
// para sempre sem dono. Duas defesas: (1) excluirComTentativas repete a exclusao algumas vezes; (2) varrerOrfaos compara as linhas
// 'excluido' do banco com o armazenamento e RELATA (simulacao, padrao) ou APAGA (real) os arquivos que sobraram.
// Seguranca: o caminho sai so do id da LINHA do banco (UUID validado pelo armazenamento); cada estudio e varrido com a RLS dele;
// um objeto que NAO esta 'excluido' nunca e tocado; idempotente.
import type { ArmazenamentoObjetos } from "./armazenamento.ts";
import type { Banco } from "./banco.ts";

const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Tenta apagar o arquivo ate `tentativas` vezes (espera curta e crescente). Devolve true se o arquivo nao existe mais; false se continuou falhando (vira orfao para a varredura). */
export async function excluirComTentativas(armazenamento: ArmazenamentoObjetos, chave: string, tentativas = 3, esperaMs = 20): Promise<boolean> {
  for (let i = 1; i <= tentativas; i++) {
    try { await armazenamento.excluir(chave); return true; } catch { if (i < tentativas) await espera(esperaMs * i); }
  }
  return false;
}

export interface OrfaoEncontrado { estudioId: string; objetoId: string; bytes: number }
export interface RelatorioOrfaos {
  modo: "simulacao" | "real";
  verificados: number;
  orfaos: OrfaoEncontrado[];
  /** So em modo real: quantos arquivos orfaos foram apagados / quantos continuaram falhando. */
  apagados: number;
  falhas: number;
}
export interface OpcoesOrfaos { modo?: "simulacao" | "real"; maxVerificar?: number; tamanhoPagina?: number }

export async function varrerOrfaos(banco: Banco, armazenamento: ArmazenamentoObjetos, opcoes: OpcoesOrfaos = {}): Promise<RelatorioOrfaos> {
  const modo = opcoes.modo ?? "simulacao";
  if (modo !== "simulacao" && modo !== "real") throw new RangeError('modo da varredura de orfaos: use "simulacao" ou "real"');
  const maxVerificar = opcoes.maxVerificar ?? 100000;
  const pagina = opcoes.tamanhoPagina ?? 500;
  if (!Number.isInteger(maxVerificar) || maxVerificar < 1 || !Number.isInteger(pagina) || pagina < 1 || pagina > 5000) throw new RangeError("limites da varredura de orfaos invalidos");
  const rel: RelatorioOrfaos = { modo, verificados: 0, orfaos: [], apagados: 0, falhas: 0 };
  const estudios = await banco.semEstudio((tx) => tx.consultar<{ estudio_id: string }>("select estudio_id from objeto_estudios_com_excluidos()"));
  for (const { estudio_id: estudioId } of estudios) {
    let depois = "";
    while (rel.verificados < maxVerificar) {
      // pagina por id (cursor): so linhas 'excluido' DESTE estudio (a RLS ja restringe; o filtro e explicito de proposito)
      const linhas = await banco.comEstudio(estudioId, (tx) => tx.consultar<{ id: string; bytes: number | string | null }>(
        "select id, bytes from objeto where estudio_id = $1 and estado = 'excluido' and id > $2 order by id limit $3", [estudioId, depois, pagina]));
      if (linhas.length === 0) break;
      for (const l of linhas) {
        depois = l.id;
        if (rel.verificados >= maxVerificar) break;
        rel.verificados++;
        let tamanho: number | null;
        try { tamanho = await armazenamento.tamanhoReal(l.id); } catch { tamanho = null; } // chave invalida/erro de leitura: nao e arquivo nosso
        if (tamanho === null) continue;
        rel.orfaos.push({ estudioId, objetoId: l.id, bytes: tamanho });
        if (modo === "real") { if (await excluirComTentativas(armazenamento, l.id)) rel.apagados++; else rel.falhas++; }
      }
      if (linhas.length < pagina) break;
    }
  }
  return rel;
}

export function resumoOrfaos(r: RelatorioOrfaos): string {
  const bytes = r.orfaos.reduce((n, o) => n + o.bytes, 0);
  return r.modo === "real"
    ? `[orfaos] modo=real: ${r.verificados} objeto(s) conferido(s); ${r.orfaos.length} arquivo(s) orfao(s) (${bytes} bytes); apagou ${r.apagados}; falhas: ${r.falhas}.`
    : `[orfaos] modo=simulacao (nada foi apagado): ${r.verificados} objeto(s) conferido(s); ${r.orfaos.length} arquivo(s) orfao(s) (${bytes} bytes) seriam apagados.`;
}
