// Respostas JSON das rotas do painel que falam com scripts (envio de fotos, "ver como a cliente"). Somente APIs Web.
export const CABECALHOS_JSON: Record<string, string> = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
};

export function jsonResp(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), { status, headers: CABECALHOS_JSON });
}

/** Erro padrao das APIs: { erro: "codigo", mensagem: "texto para a pessoa" }. */
export const jsonErro = (status: number, erro: string, mensagem: string): Response => jsonResp(status, { erro, mensagem });

/**
 * O corpo e JSON? So aceita o tipo MIME EXATO application/json (parametros como "; charset=utf-8" sao ignorados). application/jsonp,
 * application/json-patch+json e afins sao recusados (G08b). Um formulario de outro site nao consegue enviar esse tipo sem passar pela checagem de origem.
 */
export function ehJson(request: Request): boolean {
  const tipo = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  return tipo === "application/json";
}
