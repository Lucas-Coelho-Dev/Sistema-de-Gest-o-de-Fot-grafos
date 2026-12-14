# Galeria protegida: relatório de fechamento do Lote 6 (G16, TSK-0068)

Data: 14/12/2026. Base: commit `06cfe4c` (Lote 6a). Somente dados fictícios e imagens sintéticas. Ambiente local (Windows 10, 127.0.0.1); **não representa produção** (Neon e R2 não foram usados).

```
O QUE ACONTECEU: foram medidas as metas de desempenho das seções 6.1 e 6.2 do plano 09 (5 execuções, mediana), preenchido o checklist T1-T8 e escrito o roteiro de aceite para o fundador.
POR QUE: o Lote 6 fecha a galeria; sem número medido e sem roteiro, o fundador não consegue aceitar nem recusar com base em fatos.
RESULTADO: todas as metas medidas foram atingidas (detalhe em desempenho-galeria.md). A medida do pico de memória no Shift+Esc ficou "sem registro" (é manual) e está no roteiro, passo 3. 463 de 463 testes passando na última rodada completa.
IMPACTO: a galeria está pronta para o aceite do fundador; faltam só os passos manuais (memória no Shift+Esc e conferência no navegador de verdade).
PRÓXIMO PASSO: o fundador executa o roteiro da seção 4; depois a QA faz a revisão final (G17, TSK-0069).
STATUS: medição e relatórios entregues; aceite do fundador pendente.
```

## 1. Resultado dos testes automáticos

| Item | Resultado | Evidência |
|---|---|---|
| `npm test` completo (rodada da QA do Lote 6a, commit `06cfe4c`) | **463 de 463 passaram**, 0 falhas, 0 pulados, 0 cancelados; duração 1.041,5 s (17 min 21 s); saída `EXIT=0` | `relatorios/galeria-lote6a-qa-npm-test.txt` |
| Reexecução de `npm test` nesta tarefa | **Não repeti o conjunto completo**: nesta tarefa não alterei código do produto (só acrescentei `scripts/` e relatórios, que nenhum teste lê). Para conferir, rodei 4 arquivos de teste relacionados: núcleo sem `node:`, varredura T3, SQL estático e expiração: **22 de 22 passaram** (comando: `node --test test/nucleo-sem-node.test.ts test/varredura-t3.test.ts test/banco-sql-estatico.test.ts test/expiracao.test.ts`) | saída do comando, 14/12/2026 |
| Testes de navegador (`npm run test:e2e`), execução da desenvolvedora no Lote 6a | **129 passaram, 62 pulados (perfis não aplicáveis), 0 falhas** (7,4 min) | `relatorios/galeria-lote6a-e2e.txt` |
| Testes de navegador, 3 rodadas da QA no Lote 6a | **127, 128 e 126 passaram; 1 ou 2 falharam em cada**. A falha repetida foi `UNKNOWN: unknown error, open '...capturas\...-tablet-android-800.jpg'` (erro do sistema ao **gravar uma captura de tela** no teste do perfil tablet Android, não uma regra do produto); a outra (rodada 2) foi uma diferença de ações contra o desktop, no teste de consolidação | `relatorios/galeria-lote6a-qa-e2e*.txt`. **Não repeti o e2e nesta tarefa** (regravaria as capturas existentes). Fica para a QA final (G17) confirmar |

## 2. Metas de desempenho (resumo; detalhe, dados brutos e limitações em `relatorios/desempenho-galeria.md`)

Medidas em Microsoft Edge 159, Intel Core i5-7200U (4 processadores lógicos, 15,9 GB de RAM), Windows 10, 5 execuções, mediana.

| Seção | Meta | Mediana medida | Situação |
|---|---|---|---|
| 6.1 | Primeira tela (título, aviso e 12 primeiras miniaturas) ≤ 2,5 s | 2,24 s (uma das 5 execuções: 2,65 s) | **Atingida** (margem pequena; rede e CPU simuladas) |
| 6.1 | Dados até a primeira tela ≤ 1,5 MB | 0,26 MB (262.330 bytes) | **Atingida** |
| 6.1 | Foto em tela cheia ≤ 2,0 s | 1,04 s | **Atingida** |
| 6.1 | Próxima foto ≤ 0,5 s | 19,8 ms | **Atingida** |
| 6.1 | Prévia ≤ 0,6 MB; miniatura ≤ 60 KB | maiores: 0,40 MB e 11,5 KB | **Atingida** |
| 6.1 | Servidor local, página da galeria ≤ 200 ms em 95% | p95 = 11,2 ms | **Atingida** |
| 6.2 | Média por foto ≤ 4 s | 1,30 s | **Atingida** |
| 6.2 | Lote de 40, só processamento ≤ 3 min | 51,8 s | **Atingida** |
| 6.2 | Lote de 40, processamento + envio local ≤ 5 min | 72,4 s (localhost) | **Atingida** |
| 6.2 | Pico de memória da aba no **Shift+Esc** ≤ 1,5 GB | **sem registro** (medição manual; motivo: o Shift+Esc é uma janela do navegador, não acessível por automação). Medida **substituta** pelo Windows (não é Shift+Esc): maior processo 353,5 MB; soma do navegador inteiro 1.328 MB | **Sem registro** no Shift+Esc; substituta abaixo da meta |
| 6.2 | Tela responde ≤ 1 s | atraso de clique 5 ms; maior travada 27 ms | **Atingida** |
| 6.2 | 3 lotes seguidos sem travar; falha forçada termina com 40 | 5 lotes seguidos sem travar; falha forçada: 39, depois 40 de 40 | **Atingida** |

Avisos importantes: (1) o plano fala em "foto destaque", "mensagem" e botão "Entendi, ver minhas fotos", que **não existem** na galeria como foi construída; a medida da primeira tela foi adaptada (ver desempenho-galeria.md, seção 3.2). (2) A rede e a CPU lentas da seção 6.1 foram **simuladas**; celular de verdade: sem registro. (3) Tempos de internet, Neon e R2: sem registro.

## 3. Checklist T1 a T8

Legenda: AUTO = coberto por teste automático; MANUAL = depende de conferência humana (fundador no roteiro e/ou QA na G17).

| Item | Situação | Evidência / o que falta |
|---|---|---|
| T1 Texto em pt-BR, data dd/mm/aaaa, moeda R$ | **PARCIAL** | AUTO: testes de formatação (`formatarData dd/mm/aaaa`, `formatarMoeda em R$`, `formatarDataHora no fuso de São Paulo`) e `lang="pt-BR"` nas páginas, em `relatorios/galeria-lote6a-qa-npm-test.txt`. MANUAL: ler as telas da galeria, da entrega e do painel (roteiro, passos 4 a 12). Capturas de exemplo: `relatorios/galeria-g09-grade-360px.jpg`, `galeria-g12-entrega-cliente-360px.jpg` |
| T2 Celular 360 px, alvos de toque de 44 px | **AUTO no navegador simulado; MANUAL em celular de verdade** | `e2e/galeria-web.spec.ts` confere alvos < 44 px = nenhum e ausência de rolagem horizontal em 360 px e zoom de 200% (129 de 129 no e2e do Lote 6a, `relatorios/galeria-lote6a-e2e.txt`); `e2e/alvos.spec.ts` e `e2e/zoom-horizontal.spec.ts`. Celular real: **sem registro** (o servidor só aceita 127.0.0.1) |
| T3 Nenhum texto promete impedir print | **AUTO** | `test/varredura-t3.test.ts`: 7 testes passam, incluindo o **caso negativo proposital** (a varredura falha se uma tela prometer bloqueio) e a presença da frase "o site não impede print nem foto da tela" no aviso inicial, na galeria e no painel de proteção; reexecutado hoje (22 de 22 nos 4 arquivos, seção 1) |
| T4 Acessibilidade (WCAG 2.2 AA) | **PARCIAL** | AUTO: texto alternativo em toda foto ("Foto N de M, com marca d'água"), contraste do foco >= 3:1 nos dois temas, foco/teclado e tela cheia por setas (e2e `galeria-web.spec.ts`; `web-pagina.test.ts`). MANUAL: leitor de tela e conferência completa do checklist do doc. 04, seção 8: **sem registro**; fica para a QA (G17) |
| T5 Só 127.0.0.1 | **AUTO** | `test/servidor.test.ts` e `test/autenticacao.test.ts` (Host estranho recusado, 421). As medições desta tarefa rodaram em 127.0.0.1:4341 |
| T6 Só dados fictícios | **AUTO** | `test/semente.test.ts` (tudo marcado como fictício; recusa rodar com dado real); a trava da exclusão real só roda em banco fictício (`test/expiracao.test.ts`); as 40 fotos de teste são sintéticas (ruído e gradiente) |
| T7 Dado de um estúdio nunca aparece em outro (e de uma cliente em outra) | **AUTO** | Matrizes de isolamento no `npm test` (`relatorios/galeria-lote6a-qa-npm-test.txt`): camada 1 (rotas) **54 cenários, 0 vazamentos**; camada 2 (banco) **322 cenários, 0 vazamentos**; cliente X x Y x Z **9 cenários, 0 vazamentos**; papel `app_cliente` **184 cenários, 0 vazamentos**. A QA final (G17) repete os ataques |
| T8 Testes automáticos e relatório | **AUTO** | **463 de 463** (seção 1) + este relatório + `desempenho-galeria.md` |

Pendências do checklist para o aceite: T1 e T4 completos e T2 em celular real dependem de conferência humana.

## 4. Roteiro de aceite (para o fundador executar)

Tempo estimado: cerca de 1 hora e 15 minutos, mais cerca de 10 minutos de espera para criar as 40 fotos de teste. Tudo acontece no **seu computador**, com dados de mentira. Nada é enviado para fora e nada é publicado na internet.

**Sobre os nomes.** No roteiro o estúdio de teste se chama **Estúdio-Piloto**. Na tela ele aparece como "Estudio Ficticio A", porque é o estúdio de mentira criado pelo comando de teste. As clientes e as fotos também são de mentira.

**Sobre o "celular".** Por segurança, o sistema só atende dentro do seu computador (endereço `127.0.0.1`): um celular de verdade não consegue abrir o link, e **não vamos mudar isso sem a sua autorização**. Por isso, "3 pessoas no celular" é simulado: cada pessoa é um navegador diferente, no **modo celular** (no Chrome ou no Edge, aperte `F12`, depois `Ctrl+Shift+M`, e escolha um celular, por exemplo "iPhone 12" ou 360 de largura). O teste em celular de verdade só será possível quando o sistema for para a internet (Fase 2).

**Aviso que vale para todos os passos:** o site **dificulta** a cópia das fotos (marca d'água com o nome da cliente, link que vence, registro de acessos), mas **não impede print nem foto da tela**. Se você ler em alguma tela algo que prometa impedir print, anote: é um defeito.

### Preparação (uma vez)

| Passo | O que fazer | O que você deve ver |
|---|---|---|
| P1 | Abra o terminal na pasta `app` e rode `npm run semente`. | Mensagem "Semente criada (somente dados FICTICIOS)". Se aparecer "Banco ja tem a semente", está certo também. |
| P2 | Rode `node provas/gerador-imagens.ts --quantidade 40`. Demora cerca de 10 minutos. | Uma lista de 40 arquivos `sintetica-001.jpg` a `sintetica-040.jpg`, cada um com cerca de 25 MB, na pasta `app/.dados/imagens-sinteticas`. São fotos de mentira (listras e ruído, sem pessoas). |
| P3 | Rode `npm start`. Deixe o terminal aberto. | "Servidor em http://127.0.0.1:4320". |
| P4 | Abra o **Edge** e entre em `http://127.0.0.1:4320/entrar`. E-mail `ana.ficticia@exemplo.test`, senha `Senha-Ficticia-A-123`. | Você chega na tela "Início" do Estúdio-Piloto. Esta é a **janela da fotógrafa**: não a feche até o fim. |

### Parte A: criar a galeria e enviar 40 fotos de 25 MB

| Passo | O que fazer | O que você deve ver |
|---|---|---|
| 1 | No menu, abra **Galerias** e toque em **Nova galeria**. Escolha um ensaio da lista e toque em **Continuar**. Confira o nome da galeria e o texto da marca d'água (nome da cliente e um código; sem CPF e sem telefone), deixe marcado "Pedir código de 6 dígitos" e confirme. | A tela da galeria nova, no estado **rascunho**, com "0 de 60 prévias prontas". |
| 2 | Na seção **Enviar fotos**, toque em **Escolher fotos**. Abra a pasta `app/.dados/imagens-sinteticas`, selecione as 40 fotos (clique na primeira, segure `Shift` e clique na última) e confirme. | Uma lista com as 40 fotos, cada uma com barra de progresso e a frase "Preparando a prévia com a marca…" e depois "Enviando arquivo 1 de 3…" e "Enviada". A tela continua respondendo aos cliques (por exemplo, role a lista). |
| 3 | **Durante o envio**, abra o Gerenciador de tarefas do navegador: aperte `Shift+Esc` (no Edge ou Chrome). Clique com o botão direito no cabeçalho da tabela e marque **"Pegada de memória"** (ou "Memory footprint"). Observe a linha da aba do sistema (começa com "Aba:") e anote o **maior valor** que aparecer, em MB. | Um número de memória para a aba. **A meta é ficar abaixo de 1,5 GB (1.500 MB).** Na nossa medição automática, o maior processo ficou perto de 350 MB, mas **esta medição manual é a que vale e ainda não foi feita**. Anote o valor aqui: ______ MB. |
| 4 | Espere terminar. Na nossa medição levou cerca de 1 min e 12 s neste tipo de computador; cronometre o seu: ______ . | A frase **"40 de 40 fotos enviadas. Tudo certo."** (e a contagem "40 de 60 prévias prontas" ao recarregar). Nenhuma foto com "Falhou". |
| 5 | **Pule este passo.** A queda de conexão no meio do envio não dá para simular aqui, porque o sistema roda no seu próprio computador e desligar o Wi-Fi não interrompe o envio. Esse caso já foi testado de forma automática (uma foto falha de propósito e é reenviada). | Nada a conferir. Se uma foto falhar por outro motivo, aparece "Falhou: ..." naquela foto e o botão **Tentar de novo só as que falharam**; ao tocar nele, só as que falharam são reenviadas. |
| 6 | Na tela da galeria, no bloco **Publicação**, digite o **nome da cliente** exatamente como aparece em negrito e toque em **Publicar galeria**. | A galeria passa a **publicada**. Se você errar o nome, o sistema recusa e avisa. Nenhum link nasce agora: a cliente ainda não tem acesso a nada. |
| 7 | Ainda como fotógrafa, no alto da galeria, toque em **Ver como a cliente**. Confira as fotos **antes de gerar o link**. (Se você abrir esta tela com a galeria ainda em rascunho, ela avisa que não há fotos para mostrar e manda publicar primeiro: é de propósito.) | Uma tela em tamanho de celular com as fotos **com a marca d'água** do nome da cliente sobre cada uma, vista só por você. Se alguma foto estiver sem marca, **pare e avise** antes de gerar o link. |

### Parte B: link, código e 3 pessoas no celular

| Passo | O que fazer | O que você deve ver |
|---|---|---|
| 8 | Só depois de conferir as fotos no passo 7: volte para a galeria publicada e, em **Link da cliente**, toque em **Gerar link para a cliente**. | A tela "Link e código da galeria" com o link (começa com `http://127.0.0.1:4320/g/`), um **código de 6 números** e **dois botões do WhatsApp**: um com a mensagem só do link e outro só do código. **Não toque nos botões do WhatsApp** (eles abririam o WhatsApp de verdade): o sistema nunca envia nada sozinho. Copie o link e anote o código. |
| 9 | **Pessoa 1:** abra o **Chrome** (janela normal), ligue o modo celular e cole o link. | Uma página "Sua galeria de fotos" pedindo o código. Abrir o link sozinho ainda não dá acesso. |
| 10 | Digite um código **errado** e toque em **Abrir a galeria**. Depois digite o código **certo**. | O código errado é recusado com uma mensagem clara. O código certo abre a galeria: título, o aviso "Estas prévias são só para você escolher... **O site não impede print nem foto da tela**", e a grade de fotos com a marca d'água. O endereço no navegador passa a ser `/galeria`, **sem** o link comprido. |
| 11 | **Pessoa 1:** toque numa foto. Deslize para o lado (ou use as setas). Toque no coração de 5 ou 6 fotos. | A foto abre em tela cheia ("Foto N de 40"), passa para a próxima rápido, os corações ficam marcados e o contador sobe ("5 de 40 escolhidas"; o número depende do pacote). Botão direito sobre a foto não abre o menu de salvar (isto é só um incômodo: print continua possível). |
| 12 | **Pessoa 2:** abra uma **janela anônima do Chrome**, ligue o modo celular, cole o mesmo link, digite o código. **Pessoa 3:** abra uma **janela anônima do Edge** (a janela normal do Edge é a da fotógrafa) e faça o mesmo. Em cada uma, abra 2 ou 3 fotos. | As três pessoas entram. O que é de cada aparelho é só a **sessão de acesso**. As **escolhas são da galeria**: as escolhas aparecem em **todos os aparelhos que usam o mesmo link** (os corações marcados pela Pessoa 1 aparecem também nas outras janelas; recarregue a página para ver), e quem marcar ou tirar um coração muda a escolha para todos. |
| 13 | Volte à **janela da fotógrafa** (Edge normal), abra a galeria e toque em **Proteção desta galeria** (ou **Ver os acessos**). | Uma linha do tempo com "abriu o link", "viu a galeria", "abriu foto", etc., e **3 aparelhos distintos**. **Não aparece alerta de muitos aparelhos** (ele só aparece acima de 5). **Não aparece endereço de internet (IP).** Aparece o quadro "O que a proteção não faz". |
| 14 | **Pessoa 1:** toque em **Revisar e enviar**, marque "Conferi as fotos e quero enviar esta escolha" e toque em **Enviar a seleção**. | A tela mostra **"Seleção enviada. As escolhas estão travadas."** (e o aviso "Seleção enviada em dd/mm às hh:mm. Obrigada!..."). Os corações deixam de aceitar toque. Se alguém tentar mudar uma escolha, aparece "A seleção já foi enviada. As escolhas não podem mais mudar." Na janela da fotógrafa, **Ver a seleção** mostra a lista ordenada e **Exportar texto com os nomes dos arquivos** baixa um arquivo de texto. |

### Parte C: revogar o link

| Passo | O que fazer | O que você deve ver |
|---|---|---|
| 15 | Na janela da fotógrafa, na galeria, toque em **Cancelar o link** (e confirme, se pedir). | "Link cancelado. Quem estava com a galeria aberta perde o acesso na próxima vez que tocar em qualquer coisa." |
| 16 | **Pessoa 2 ou 3** (que ainda está com a galeria aberta): primeiro **toque** em uma foto; depois, em outra tentativa, **recarregue** a página. | Ao **tocar**: a mensagem **"Este link não está mais ativo"**, sem mostrar fotos. Ao **recarregar**: a página **"Link indisponível"**, também sem fotos. |
| 17 | Cole o link antigo numa janela nova. | A página **"Link indisponível"**, sem mostrar fotos. Ela não diz se o link nunca existiu, venceu ou foi cancelado (de propósito, para não dar pistas a quem não deveria ter o link). |
| 18 | Na galeria da fotógrafa, toque em **Gerar link para a cliente** de novo. | Um **link novo e um código novo**. Só para conferir que o novo funciona, use-o numa das janelas: a galeria abre. O link antigo continua morto. |

### Parte D: liberar a entrega das fotos finais

| Passo | O que fazer | O que você deve ver |
|---|---|---|
| 19 | **Antes de liberar:** na janela da Pessoa 1, abra `http://127.0.0.1:4320/galeria/entrega` (ou veja a galeria). | A mensagem **"As fotos finais ainda não estão disponíveis"** (ou elas não foram liberadas, ou o prazo terminou) e nenhum aviso verde "Suas fotos finais estão liberadas". As fotos sem marca **não** aparecem em lugar nenhum. |
| 20 | Na janela da fotógrafa, na galeria, toque em **Abrir a entrega**. | A tela "Entrega das fotos finais" com a seção **Liberar entrega**. |
| 21 | Marque **"Pagamento conferido..."** (sem essa marca, nada muda), deixe o prazo de **20 dias** e toque em **Liberar entrega**. | A entrega aparece como liberada, com o prazo ("Baixe até dd/mm") e o registro de quem liberou e quando. **O sistema não confere pagamento: quem confere é você** (isso é uma regra provisória até o financeiro existir). |
| 22 | **Pessoa 1** (use o link novo, se precisar): recarregue a galeria. | Um aviso verde **"Suas fotos finais estão liberadas. Toque aqui para baixar."**. Ao tocar: a tela **"Suas fotos finais"**, "Baixe até dd/mm" e o botão **Baixar todas, uma a uma** (não é um arquivo ZIP: baixa uma foto por vez). |
| 23 | Toque em **Baixar** numa foto. | O download da foto **sem marca d'água**, com o arquivo grande (cerca de 25 MB). Na janela da fotógrafa, a lista de acessos registra o download da foto final (tipo `baixou_alta`; o texto exato na tela pode variar). |

### Parte E: expirar com o relógio simulado (sem apagar nada)

Aqui o relógio do computador **não** é mexido: o comando "finge" que passaram alguns dias e **só mostra** o que seria apagado. Ele **nunca apaga nada** e **não tem a opção `--real`**. Não use a opção `--real` do outro comando (`npm run expirar -- --real`) neste roteiro.

| Passo | O que fazer | O que você deve ver |
|---|---|---|
| 24 | Pare o servidor: no terminal do `npm start`, aperte `Ctrl+C`. (O banco local só aceita um programa por vez.) | O terminal volta ao prompt. |
| 25 | Rode `node scripts/simular-expiracao.ts` (relógio de hoje). | "SIMULACAO (nada e apagado)" e "APAGARIA ... 0 alta(s) e 0 previa(s)/miniatura(s)": hoje nada venceu. |
| 26 | Rode `node scripts/simular-expiracao.ts --dias 25` (finge que passaram 25 dias, mais que os 20 do prazo da entrega). | "APAGARIA (simulacao, nada foi apagado)" com um número **maior que 0 de "alta(s)"** (as fotos finais da galeria cujo prazo venceu). As prévias ainda não aparecem (o prazo delas é maior). |
| 27 | Rode `node scripts/simular-expiracao.ts --dias 100` (mais que os 90 dias de prévias). | Agora aparecem também **previa(s)/miniatura(s)** a apagar, com o total em bytes, e links e sessões vencidos. A galeria, as linhas das fotos e o histórico de acessos **continuam** (só os arquivos seriam apagados). |
| 28 | Rode `npm start` de novo, abra a galeria no painel e confira que **as fotos continuam lá**. | Nada foi apagado de verdade. Se você vir uma foto sumir, **pare e avise**: seria um defeito grave. |
| 29 | Opcional: na tela **Início** do painel, procure os avisos de prazo ("faltam 7 dias" e "faltam 2 dias"): eles só aparecem quando um prazo está nessa janela real. Com os prazos recém-criados, é normal **não** aparecerem. | Sem aviso é normal neste teste. |

### Anotações do fundador

| Item | Resultado | Observação |
|---|---|---|
| Pico de memória da aba (passo 3) | ______ MB (meta < 1.500 MB) | |
| Tempo do lote de 40 fotos (passo 4) | ______ | |
| 40 de 40 enviadas | ( ) sim ( ) não | |
| 3 pessoas entraram e viram só a própria sessão | ( ) sim ( ) não | |
| Link cancelado derrubou quem estava com a galeria aberta | ( ) sim ( ) não | |
| Entrega só apareceu depois de liberar | ( ) sim ( ) não | |
| Simulação de expiração só relatou, sem apagar | ( ) sim ( ) não | |
| Algum texto prometeu impedir print? | ( ) não ( ) sim, qual: | |

## 5. O que ficou sem registro e o que precisa do fundador

| Sem registro | Motivo | Como resolver |
|---|---|---|
| Pico da aba no Shift+Esc (Chrome/Edge comum) | Tela manual do navegador; não pode ser lida por automação | Roteiro, passo 3 |
| Repetição do atraso de tela em Chrome/Edge comum, usado por pessoa | A medição automática (navegador sem janela) deu 26 a 94 ms, mas não é o navegador comum | Roteiro, passos 2 a 4 (observar se a tela responde) |
| Celular de verdade e rede móvel | O servidor só aceita 127.0.0.1 (regra de segurança) | Fase 2 (internet) ou autorização expressa do fundador para expor na rede local |
| Computador mais fraco, internet, Neon, R2 | Só existe esta máquina e o ambiente é local | Fase 2 |
| "Foto destaque" e botão "Entendi, ver minhas fotos" (plano 09, seção 6.1) | Não existem na galeria construída | Decisão do CTO/fundador: remedir se forem criados |
| WCAG completo e leitor de tela | Conferência humana | QA final (G17) |

Decisão pedida ao fundador: autorizar ou não a medição em celular de verdade (exige expor o servidor temporariamente na rede local; não foi feito).

## 6. Arquivos desta tarefa

- `relatorios/galeria.md` (este) e `relatorios/desempenho-galeria.md`
- `relatorios/desempenho-galeria-dados.json` (dados brutos das 5 execuções)
- `scripts/medir-galeria.ts`, `scripts/amostrar-memoria.ps1` (medição) e `scripts/simular-expiracao.ts` (simulação de expiração com relógio adiantado; só relata)
- Nenhum arquivo de produção (`src/`, `migracoes/`, `test/`, `e2e/`) foi alterado; nenhum relatório existente foi removido.
