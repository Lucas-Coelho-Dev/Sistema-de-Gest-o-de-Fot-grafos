// Links assinados de arquivo gerados para as PAGINAS da fotografa (miniaturas na galeria, "ver como a cliente").
// O link e vinculado a sessao da FOTOGRAFA que pediu (cookie "sessao"): copiado para outro aparelho, nao abre. Validade curta (minutos).
import type { Configuracao } from "../nucleo/config.ts";
import { resumoToken, TOKEN_VALIDO } from "../nucleo/autenticacao.ts";
import { assinarLink, type TipoSessao, type Variante } from "../nucleo/links-assinados.ts";
import { COOKIE, lerCookie } from "./rotas-auth.ts";

export const VALIDADE_LINK_PAGINA_SEG = 300;

/** Devolve uma funcao (objetoId, variante) -> "/arquivos/<token>", ou null se o armazenamento nao esta configurado. */
export async function assinadorDaFotografa(request: Request, config: Configuracao, estudioId: string, galeriaId: string, tipo: Extract<TipoSessao, "fotografa" | "previa">):
  Promise<((objetoId: string, variante: Variante) => Promise<string>) | null> {
  const cfg = config.arquivos;
  const cookie = lerCookie(request, COOKIE);
  if (!cfg || !cookie || !TOKEN_VALIDO.test(cookie)) return null;
  const sessaoId = await resumoToken(cookie);
  const agora = (cfg.agora ?? (() => new Date()))();
  return async (objetoId, variante) => `/arquivos/${await assinarLink(cfg.chaves, { estudioId, galeriaId, objetoId, variante, tipo, sessaoId, validadeSeg: VALIDADE_LINK_PAGINA_SEG }, agora)}`;
}
