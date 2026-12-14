// Trava tecnica da exclusao REAL (TSK-0072, item 5). A exclusao real (EXPIRACAO_MODO=real no servidor e `npm run expirar -- --real`) so e
// aceita quando TODO estudio do banco e marcado como ficticio (coluna estudio.ficticio, migracao 0012: a semente grava true; tudo que a
// fotografa cria pelas telas fica false). Banco vazio tambem passa. Nao ha como contornar por variavel: dado real so depois de TSK-0036/TSK-0037 e
// da confirmacao do fundador (a trava sera trocada/relaxada nessa tarefa). Fora do nucleo: usa o acesso privilegiado do adaptador local.
import type { AcessoPrivilegiado } from "../../nucleo/banco.ts";

export class ErroDadosReais extends Error {
  readonly estudiosReais: number;
  constructor(estudiosReais: number) {
    super(`Exclusao REAL recusada: o banco tem ${estudiosReais} estudio(s) que NAO sao ficticios. Use o modo simulacao (padrao). A exclusao real so e permitida em banco com dados ficticios (semente) ate TSK-0036, TSK-0037 e a confirmacao do fundador.`);
    this.name = "ErroDadosReais";
    this.estudiosReais = estudiosReais;
  }
}

/** Lanca ErroDadosReais se existir qualquer estudio nao ficticio. Chamar ANTES de qualquer exclusao real. */
export async function exigirBancoFicticio(banco: AcessoPrivilegiado): Promise<void> {
  const n = await banco.transacaoPrivilegiada(async (tx) => (await tx.consultar<{ n: number }>("select count(*)::int as n from estudio where not ficticio"))[0].n);
  if (n > 0) throw new ErroDadosReais(n);
}
