// Mensagens padrao em pt-BR, em linguagem simples (sem jargao tecnico).
export const MSG = {
  erroGenerico: "Algo deu errado. Tente novamente em instantes.",
  naoEncontrado: "Não encontramos esta página.",
  semPermissao: "Você não tem permissão para ver isto.",
  sessaoExpirada: "Sua sessão terminou. Entre novamente para continuar.",
  campoObrigatorio: "Preencha este campo.",
  emailInvalido: "Digite um e-mail válido, como nome@exemplo.com.",
  dataInvalida: "Digite uma data válida no formato dd/mm/aaaa.",
  valorInvalido: "Digite um valor válido, como R$ 150,00.",
  salvoComSucesso: "Salvo com sucesso.",
  carregando: "Carregando...",
  emBreve: "Disponível em breve.",
  semResultados: "Nada encontrado.",
} as const;

export const campoObrigatorio = (rotulo: string): string => `${rotulo}: ${MSG.campoObrigatorio.toLowerCase()}`;
