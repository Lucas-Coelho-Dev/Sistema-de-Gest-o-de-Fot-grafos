// Chave FICTICIA so para testes (nao protege nada de verdade): 32 bytes em base64. O servidor real gera a propria chave.
export const CHAVE_TESTE = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => (i * 7 + 1) & 255)));
