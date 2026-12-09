// Adaptador de pasta local do armazenamento de objetos (Fase 1). Padrao: app/.dados/objetos/ (fora do Git, nunca servido
// por URL: a unica porta de leitura e a rota /arquivos/<token>, que confere tudo no banco antes de chamar ler()).
// Defesa contra travessia de pastas em 3 camadas: (1) a chave e UUID minusculo estrito (regex ancorada); (2) o nome do arquivo
// e montado so com a chave (sem texto de usuario); (3) path.resolve + checagem de prefixo da raiz antes de tocar no disco.
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, link, lstat, mkdir, open, rm, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import {
  ErroArmazenamento, validarChaveObjeto, validarReserva,
  type ArmazenamentoObjetos, type ObjetoLido, type ResultadoGravacao,
} from "../../nucleo/armazenamento.ts";

export class ArmazenamentoPasta implements ArmazenamentoObjetos {
  private readonly raiz: string;
  private readonly reservas = new Map<string, number>();

  constructor(raiz: string) {
    if (typeof raiz !== "string" || raiz.trim() === "") throw new Error("raiz do armazenamento obrigatoria");
    this.raiz = resolve(raiz);
  }

  /** Caminho do arquivo da chave, sempre DENTRO da raiz. Chave fora do formato UUID: ErroArmazenamento("chave_invalida"). */
  caminhoDe(chave: string): string {
    validarChaveObjeto(chave);
    const caminho = resolve(join(this.raiz, chave.slice(0, 2)), `${chave}.bin`);
    if (!caminho.startsWith(this.raiz + sep)) throw new ErroArmazenamento("chave_invalida", "Chave de objeto invalida.");
    return caminho;
  }

  async reservar(chave: string, bytesReservados: number): Promise<void> {
    validarChaveObjeto(chave);
    this.reservas.set(chave, validarReserva(bytesReservados));
  }

  async gravar(chave: string, fluxo: ReadableStream<Uint8Array>): Promise<ResultadoGravacao> {
    const destino = this.caminhoDe(chave);
    const limite = this.reservas.get(chave);
    if (limite === undefined) throw new ErroArmazenamento("sem_reserva", "Nao ha reserva para esta chave.");
    if (await this.existe(destino)) throw new ErroArmazenamento("ja_existe", "Objeto ja gravado.");
    await mkdir(dirname(destino), { recursive: true });
    const temporario = `${destino}.${randomUUID()}.tmp`; // gravado inteiro aqui e renomeado so ao concluir
    const arquivo = await open(temporario, "wx");
    const resumo = createHash("sha256");
    const leitor = fluxo.getReader();
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        if (!(value instanceof Uint8Array)) throw new ErroArmazenamento("fluxo_invalido", "O fluxo deve entregar bytes.");
        total += value.length;
        if (total > limite) throw new ErroArmazenamento("limite_excedido", "Envio acima do tamanho reservado."); // corta ANTES de gravar o excesso
        await arquivo.write(value);
        resumo.update(value);
      }
    } catch (e) {
      await leitor.cancel().catch(() => {}); // para de consumir o envio
      await arquivo.close().catch(() => {});
      await rm(temporario, { force: true });
      throw e;
    }
    await arquivo.close();
    // CRIACAO EXCLUSIVA (pendencia da revisao G02): link() falha com EEXIST se o destino ja existe, sem sobrescrever; o conteudo so
    // aparece completo (o temporario ja estava inteiro). Dois envios simultaneos da mesma chave: so um vence, o outro recebe "ja_existe".
    try {
      try {
        await link(temporario, destino);
      } catch (e) {
        const codigo = (e as NodeJS.ErrnoException).code;
        if (codigo === "EEXIST") throw new ErroArmazenamento("ja_existe", "Objeto ja gravado.");
        if (codigo !== "EPERM" && codigo !== "ENOSYS" && codigo !== "ENOTSUP" && codigo !== "EXDEV") throw e;
        await copyFile(temporario, destino, constants.COPYFILE_EXCL); // sistema sem link rigido: copia exclusiva (falha se existir)
      }
    } catch (e) {
      await rm(temporario, { force: true });
      if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new ErroArmazenamento("ja_existe", "Objeto ja gravado.");
      throw e;
    }
    await rm(temporario, { force: true });
    this.reservas.delete(chave);
    return { bytes: total, sha256: resumo.digest("hex") };
  }

  async ler(chave: string): Promise<ObjetoLido | null> {
    const caminho = this.caminhoDe(chave);
    const info = await lstat(caminho).catch(() => null); // lstat: link simbolico nao e arquivo regular
    if (!info || !info.isFile()) return null;
    return { bytes: info.size, fluxo: Readable.toWeb(createReadStream(caminho)) as unknown as ReadableStream<Uint8Array> };
  }

  async tamanhoReal(chave: string): Promise<number | null> {
    const info = await lstat(this.caminhoDe(chave)).catch(() => null);
    return info && info.isFile() ? info.size : null;
  }

  async excluir(chave: string): Promise<boolean> {
    const caminho = this.caminhoDe(chave);
    this.reservas.delete(chave);
    try {
      await unlink(caminho);
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw e;
    }
  }

  private async existe(caminho: string): Promise<boolean> {
    return (await lstat(caminho).catch(() => null)) !== null;
  }
}
