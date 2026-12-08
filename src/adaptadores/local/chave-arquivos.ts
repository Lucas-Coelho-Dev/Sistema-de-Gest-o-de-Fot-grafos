// Chave dos links de arquivo (ARQUIVOS_CHAVE) para o comando `npm start`.
// Escolha de projeto (para o fundador nao ter de configurar nada na 1a execucao):
//  - se ARQUIVOS_CHAVE existir no ambiente OU em app/.env, ela e validada de forma ESTRITA (base64, >= 32 bytes). Valor
//    presente porem curto/invalido NUNCA e substituido em silencio: o servidor nao inicia e explica o motivo;
//  - se nao existir em lugar nenhum, uma chave aleatoria de 32 bytes e gerada UMA vez e gravada em app/.env (arquivo
//    ignorado pelo Git). O valor da chave nunca e impresso. Quem usa o servidor so por esta maquina nao precisa fazer nada.
// A funcao iniciarServidor() continua exigindo a chave: sem ela (ou com menos de 32 bytes) o servidor nao sobe.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { decodificarChave, ErroChave, paraBase64Url } from "../../nucleo/links-assinados.ts";

export type OrigemChave = "ambiente" | ".env" | "gerada";

/** Le `ARQUIVOS_CHAVE=valor` de um .env simples (linhas VAR=valor, # comentarios, aspas opcionais). So essa variavel. */
export function lerChaveDoEnv(conteudo: string): string | undefined {
  let achada: string | undefined;
  for (const linhaBruta of conteudo.split(/\r?\n/)) {
    const linha = linhaBruta.trim();
    if (linha === "" || linha.startsWith("#")) continue;
    const m = /^(?:export\s+)?ARQUIVOS_CHAVE\s*=\s*(.*)$/.exec(linha);
    if (m) achada = m[1].trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return achada;
}

export function prepararChaveArquivos(opcoes: { env: Record<string, string | undefined>; pastaApp: string }): { chave: string; origem: OrigemChave } {
  const doAmbiente = opcoes.env.ARQUIVOS_CHAVE;
  if (doAmbiente !== undefined && doAmbiente.trim() !== "") {
    decodificarChave(doAmbiente); // lanca ErroChave se curta/invalida
    return { chave: doAmbiente.trim(), origem: "ambiente" };
  }
  const arquivoEnv = join(opcoes.pastaApp, ".env");
  if (existsSync(arquivoEnv)) {
    const valor = lerChaveDoEnv(readFileSync(arquivoEnv, "utf8"));
    if (valor !== undefined && valor !== "") {
      try { decodificarChave(valor); } catch (e) { throw new ErroChave(`${(e as Error).message} (valor em ${arquivoEnv})`); }
      return { chave: valor, origem: ".env" };
    }
  }
  const chave = paraBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const prefixo = existsSync(arquivoEnv) && !readFileSync(arquivoEnv, "utf8").endsWith("\n") && readFileSync(arquivoEnv, "utf8") !== "" ? "\n" : "";
  appendFileSync(arquivoEnv, `${prefixo}# Chave dos links de arquivo (gerada automaticamente; nao compartilhe nem coloque no Git)\nARQUIVOS_CHAVE=${chave}\n`, { mode: 0o600 });
  return { chave, origem: "gerada" };
}
