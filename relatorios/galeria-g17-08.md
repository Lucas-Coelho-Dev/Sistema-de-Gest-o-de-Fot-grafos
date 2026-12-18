# G17-08: remover a localização (GPS) das fotos em alta (TSK-0078, DEC-0027), revisão 2

Desenvolvedor: Diego. Base: árvore atual do app (sem commit; o CEO faz). Esta revisão corrige os 4 achados da QA que reprovou a primeira entrega.

```
O QUE ACONTECEU: a limpeza da alta passou de "lista negativa" (apaga o que conheço) para LISTA BRANCA (só sai o que está na lista de permitidos); o Exif é remontado do zero; o APP13 guarda só o IPTC; o varredor de JPEG ficou linear; e a falha depois do cabeçalho agora dá o mesmo 404.
POR QUE: a QA provou vazamento de GPS pelos recursos Photoshop 0x0422/0x0423/0x0424 e pelo APP3 Meta, e uma trava de CPU com preenchimento 0xFF (100 KB prendiam o servidor por ~23 s).
RESULTADO: 35 testes novos/ajustados nos 3 arquivos de limpeza (14 deles são as regressões dos ataques da QA). npm test: 502 de 502. Spec e2e da galeria: 2 de 2. Fuzz da QA (6000 arquivos): 0 vazamentos.
IMPACTO: nada muda em autenticação, RLS, isolamento ou regra de acesso. A alta sai sem a miniatura do Exif e sem textos livres (descrição, comentário, MakerNote, etc.), por decisão de segurança do CEO. Sem dependência nova.
PRÓXIMO PASSO: nova rodada da QA; o fundador baixa uma alta com GPS e confere em um leitor de metadados.
STATUS: corrigido e testado; limites na seção 6.
```

## 1. Abordagem (inalterada): limpar na hora de servir

Limpar na leitura (em `rotaArquivos`, depois de HMAC, vínculo com a sessão e RLS) cobre as fotos antigas sem migração, não toca no hash/tamanho gravados (`objeto.sha256`, `bytes`), mantém os links HMAC `/arquivos` e preserva o original da fotógrafa. Limpar só no envio exigiria migrar tudo o que já está gravado (irreversível e sujeito a falha), mudar hash, tamanho e cota, e depender de todo caminho de envio e substituição. Detalhes na primeira versão deste relatório; a decisão não mudou.

## 2. Achados da QA e correções

| # | Gravidade | Achado | Correção | Prova |
|---|---|---|---|---|
| 1 | Alta | Recursos Photoshop 0x0422/0x0423 (Exif) e 0x0424 (XMP) passavam com o GPS; só o 0x0404 era limpo | O APP13 é remontado só com o recurso 0x0404 (IPTC), já limpo; qualquer outro recurso 8BIM sai. Sem 0x0404 ou com estrutura inválida, o segmento sai inteiro | `QA 1)` x5 em `test/limpeza-gps-regressao.test.ts` |
| 2 | Alta | CPU travada: cada 0xFF de preenchimento virava um pedaço de 1 byte; `fila.shift()` tornava o processo quadrático (100 KB = ~23 s; 3 MB não terminava) | Preenchimento 0xFF consumido em bloco (nunca vira pedaço); fila com índice no lugar de `shift()`; buffer interno com crescimento dobrado (sem recopiar o segmento pendente a cada pedaço); tetos: 4096 segmentos por arquivo, 8 MB lidos antes do primeiro SOS, 4 MB de saída antes do SOS, 8 imagens por arquivo | `QA 5)` x4, medidas abaixo |
| 3 | Média | Lista negativa (COM, APP3 Meta etc. passavam) | LISTA BRANCA (seção 3); o Exif é remontado só com tags permitidas | `QA 2)`, `QA 3)`, `QA 4)` |
| 4 | Baixa | Falha depois do cabeçalho virava 400 "Requisicao invalida." | A rota agora limpa a foto INTEIRA antes de começar a resposta (`limparJpegCompleto`, teto = tamanho do arquivo). Qualquer falha, em qualquer ponto, é o mesmo 404 e nenhum byte sai (nunca uma foto cortada). `Content-Length` voltou, exato | testes de rota e de servidor real (porta 4341) com caso "quebra depois do cabeçalho" = 404 |

Custo do achado 4: a rota segura a foto limpa na memória (até o tamanho do arquivo, ~25 MB) antes de responder. O servidor local já fazia isso (`servidor.ts` usa `resp.arrayBuffer()`), então o pico por download não piorou. O limpador em si continua em fluxo (`limparFluxoJpeg`, testado com 26 MB e pico de RSS abaixo de 150 MB), útil quando o servidor passar a transmitir de verdade.

Medidas do pior caso (máquina local, `test/limpeza-gps-regressao.test.ts`):
- 100 KB de 0xFF antes do SOS: 3 ms (antes: ~23 s). 3 MB: 35 ms (antes: não terminava).
- Cenários de 25 MB, todos abaixo de 5 s (o teste exige < 5000 ms cada; o conjunto dos 6 cenários levou 5,8 s no total, incluindo montar os arquivos de 25 MB):
  (a) 25 MB só de 0xFF antes do SOS: recusado pelo teto de leitura do cabeçalho; (b) 7 MB de 0xFF + foto válida em pedaços de 4 KB: passa;
  (c) 25 MB de segmentos APP3 de 4 bytes: recusado pelo teto de segmentos; (d) scan de 25 MB só de `FF 00` e RSTn: passa, bytes idênticos;
  (e) scan de 25 MB só de 0xFF: processado; (f) segmento de 64 KB entregue byte a byte (pedaços de 1 byte): passa.

## 3. Lista branca: o que sai e o que fica

**Mantidos**
- Segmentos de imagem, repassados byte a byte, sem recomprimir: SOI, DQT, DHT, DAC, DRI, DNL, SOF0-3/5-7/9-11/13-15, SOS, os dados comprimidos (com RSTn) e EOI.
- APP0 JFIF; JFXX só se NÃO for miniatura JPEG (código 0x10 sai).
- APP2 `ICC_PROFILE` (perfil de cor, idêntico).
- APP14 `Adobe`.
- APP1 Exif REMONTADO: só as tags abaixo.
  - IFD0: Make, Model, Orientation, XResolution, YResolution, ResolutionUnit, DateTime, YCbCrPositioning.
  - Exif IFD: ExposureTime, FNumber, ExposureProgram, ISO (8827, 8830, 8833), ExifVersion, DateTimeOriginal, DateTimeDigitized, ComponentsConfiguration, ShutterSpeed, Aperture, Brightness, ExposureBias, MaxAperture, SubjectDistance, MeteringMode, LightSource, Flash, FocalLength, SubSecTime (3), FlashpixVersion, ColorSpace, PixelX/YDimension, FocalPlane (3), SensingMethod, FileSource, SceneType, CustomRendered, ExposureMode, WhiteBalance, DigitalZoomRatio, FocalLengthIn35mm, SceneCaptureType, GainControl, Contrast, Saturation, Sharpness, SubjectDistanceRange, LensSpecification, LensMake, LensModel.
  - Textos ASCII só se tiverem até 64 caracteres imprimíveis; valores de até 256 bytes.
- APP1 XMP, com os campos de local e de texto livre trocados por espaços (mesmo tamanho): `exif:GPS*`, `exif:UserComment`, `exif:MakerNote`, `photoshop:City/State/Country/Headline/Instructions/CaptionWriter`, `tiff:ImageDescription`, `dc:description`, `Iptc4xmpCore:Location/CountryCode`, `Iptc4xmpExt:LocationCreated/LocationShown/CountryName/ProvinceState/City/Sublocation/WorldRegion`. Créditos, modelo etc. ficam. Se o XMP não puder ser provado limpo (UTF-16, namespace padrão do exif), sai inteiro.
- APP13 com SÓ o recurso 8BIM 0x0404 (IPTC), com 2:40, 2:90, 2:92, 2:95, 2:100, 2:101 e 2:120 (instruções, cidade, sublocal, estado, código do país, país, legenda) zerados. Autor e demais campos ficam.

**Removidos**
- Todo COM (comentários), em qualquer formato de coordenada.
- Todo APPn que não esteja acima: APP3 Meta, APP4 a APP12, APP15, MPF (APP2 sem `ICC_PROFILE`), Ducky, MakerNote proprietário em segmento próprio etc.
- XMP estendido; qualquer APP1 desconhecido.
- No Exif: o GPS IFD inteiro, MakerNote, UserComment, ImageDescription, Artist, Copyright, Software, números de série, dono da câmera, Interop IFD, offsets de fuso (OffsetTime), SubjectArea/Location e a MINIATURA (IFD1 e o JPEG dentro). Como o Exif é remontado, não sobram bytes soltos do original.
- No APP13: todos os recursos 8BIM exceto 0x0404 (0x0422, 0x0423, 0x0424, 0x040C etc.).
- Marcadores desconhecidos ou fora da lista (JPGn, 0x02-0xBF, EXP etc.) e qualquer byte depois do último EOI (a segunda imagem de um arquivo MPO é mantida e limpa pelo mesmo critério).
- Um arquivo cujo EOI chega sem nenhum SOS (sem scan) é recusado.

## 4. Provas (testes)

Arquivos de teste: `test/limpeza-gps.test.ts` (19), `test/limpeza-gps-regressao.test.ts` (14), `test/limpeza-gps-servidor.test.ts` (2, servidor real na porta 4341), ajudante `test/jpeg-gps.ts`. Regressões da QA (todas em `limpeza-gps-regressao.test.ts`):

| Ataque da QA | Teste |
|---|---|
| Recurso 0x0422 (Exif com GPS) | `QA 1) APP13 com recurso 0x0422` |
| Recurso 0x0423 (Exif com GPS, little-endian) | `QA 1) ... 0x0423` |
| Recurso 0x0424 (XMP com GPS) | `QA 1) ... 0x0424` |
| APP13 misto e malformado | `QA 1) APP13 misto`, `QA 1) APP13 malformado` |
| APP3 Meta com TIFF/GPS (e outros APPn, MPF, JFXX com miniatura) | `QA 3) APP3 'Meta'...` |
| COM com coordenadas em DMS UTF-8 e em decimais | `QA 2) COM com coordenadas...` |
| MakerNote com GPS (mais UserComment, ImageDescription, Artist, miniatura) | `QA 4) MakerNote com GPS...` |
| Pior caso de 0xFF (100 KB, 3 MB, 25 MB) e afins | `QA 5)` x4 |

Pontos do critério de aceite: (1) GPS no Exif e no XMP sai (`1) alta com GPS...`); (2) orientação, ICC, câmera e bytes comprimidos idênticos (`2) orientação, câmera...`, `2) só segmentos permitidos: IDÊNTICA`, MPO, progressivo, 26 MB); (3) foto gravada antes da mudança sai limpa pela rota real e pelo servidor real; (4) malformados nunca saem com GPS nem derrubam (`4)` x7, fuzz de 400 arquivos com checagem binária estrita, servidor real).
Também reexecutei os scripts da QA: `ff.ts` (100/200/400 KB de 0xFF: 10, 5 e 6 ms) e `adv2.ts` (todos os ataques `vazou=[]`; fuzz de 6000 arquivos: 5878 entregues, 122 recusados, **0 com vazamento**, 0 lentos; 0 truncados entregues como ok).

Testes existentes ajustados (nenhuma asserção enfraquecida): `arquivos-assinados.test.ts` (alta de exemplo agora é um JPEG sintético válido). Em `limpeza-gps.test.ts`, as expectativas passaram a refletir a lista branca (COM sai; sem Exif nem XMP a saída é idêntica; Exif remontado em vez de "mesmo tamanho").

## 5. Execução

Comandos na pasta `<app>`; servidor próprio de teste na porta 4341; nada na 4320 nem em `.dados`.
- `npm test` (`relatorios/galeria-g17-08-npm-test.txt`): **502 testes, 502 passaram, 0 falharam, 0 cancelados, 0 ignorados**, `exit 0`.
- Spec e2e da galeria (`relatorios/galeria-g17-08-e2e-galeria.txt`): `npx playwright test e2e/galeria-entrega.spec.ts e2e/galeria-cliente.spec.ts --project=desktop-chrome-1440`: **2 de 2 passaram**, `exit 0` (o de entrega baixa a alta pelo navegador real). O e2e COMPLETO não foi reexecutado nesta revisão, por pedido do CEO (ele regrava capturas versionadas). A última execução completa (primeira versão do código) está em `relatorios/_antigos_g17-08/` (129 passaram, 0 falharam, depois de 1 timeout de lentidão reexecutado) e NÃO vale como prova da versão atual.
- Diferença 456 (QA) x 488 (minha 1ª entrega) x 502 (agora): a base anterior à tarefa tinha 467 testes (`galeria-g17b-npm-test.txt`); 467 + 21 novos = 488 na 1ª entrega; agora 467 + 35 = 502. **Não consegui reproduzir os 456**: aqui nenhum teste é filtrado, ignorado ou cancelado. Hipóteses (não verificadas): a QA rodou uma cópia da árvore sem alguns arquivos de teste, com `--test-name-pattern`/filtro, ou uma execução interrompida (arquivos cancelados não entram na contagem); 456 = 467 − 11 sugere perda de arquivos de teste, mas não tenho o log dela. Peço a saída do `npm test` da QA (ou o `git status` da árvore usada) para fechar.

## 6. Limites conhecidos

1. Texto livre em IPTC fora dos campos zerados (por exemplo palavras-chave 2:25) e em ICC não é inspecionado.
2. Textos ASCII curtos mantidos (Make, Model, LensModel) não são validados quanto ao conteúdo, só quanto a tamanho e caracteres.
3. A rota segura a foto limpa na memória (até ~25 MB) antes de responder, para poder dar 404 em vez de uma foto cortada.
4. Foto cujo JPEG não passe na limpeza (corrompido) deixa de ser baixável (404); a fotógrafa pode reenviar a alta.
5. O limpador remove a miniatura do Exif: visualizadores que mostram a miniatura embutida passam a gerar a própria.
6. Não verifiquei com foto de câmera real nem em leitor de metadados externo (só JPEGs sintéticos e o e2e).
7. Efeito colateral do e2e anterior: `npm run test:e2e` regravou capturas versionadas em `relatorios/` (o CEO cuida delas no commit).

## 7. Arquivos

- Reescrito: `src/nucleo/limpeza-gps.ts`
- Alterado: `src/web/arquivos.ts` (limpa a foto inteira antes de responder; 404 em qualquer falha; `Content-Length` exato)
- Testes: `test/limpeza-gps.test.ts`, `test/limpeza-gps-regressao.test.ts` (novo), `test/limpeza-gps-servidor.test.ts`, `test/jpeg-gps.ts`, `test/arquivos-assinados.test.ts`
- Relatório e saídas: `relatorios/galeria-g17-08.md`, `relatorios/galeria-g17-08-npm-test.txt`, `relatorios/galeria-g17-08-e2e-galeria.txt`, `relatorios/_antigos_g17-08/` (saídas da versão anterior)
