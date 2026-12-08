# Verificação de nomes do produto — Pesquisa (consultado em 2026-12-08)

Tarefa TSK-0047. Somente consulta pública. Nada foi registrado, comprado nem cadastrado. Sem contas e sem formulários.

## Resumo executivo
- Nenhum dos 8 nomes tem, nas buscas feitas, um sistema de gestão/galeria para fotógrafos com o mesmo nome. Isso NÃO equivale a liberdade jurídica.
- Seis dos oito têm o `.com.br` já registrado (Revela, Primeira Luz, Lume, Contato, Fotograma, Colo e Aurora, ou seja, sete; só Ateliê de Luz na grafia `atelierdeluz.com.br` estava livre).
- A busca de marcas do INPI NÃO foi acessível (HTTP 503 em 08/12/2026). A coluna INPI é "sem registro" para todos e é a lacuna mais importante. Passo a passo manual na seção Lacunas.
- Instagram: o handle exato existe em quase todos (ver tabela). Só leitura pública, sem login.
- Recomendação: **Primeira Luz** (1ª) com reserva em **Ateliê de Luz** (2ª), ambos sujeitos à checagem manual no INPI. Veja a seção final.

## Método e limites
- `.com.br`: endpoint público do Registro.br `https://registro.br/v2/ajax/avail/raw/<dominio>.com.br`. Retorno `status 2` = registrado (traz vencimento e servidores DNS); `status 0` = sem registro no momento da consulta (livre, mas pode ser pego a qualquer momento). Observação: a interpretação do código é INFERÊNCIA minha pelo padrão das respostas (domínios sabidamente ocupados retornam 2 com datas; o livre retorna 0 sem datas).
- `.com`: apenas abri o site para ver se há negócio ativo. Não consultei registro WHOIS.
- Apps: busca web geral (resultados da App Store aparecem; Google Play não foi consultado de forma direta, "sem registro").
- Redes: abri `instagram.com/<nome>` sem login. TikTok, Facebook e YouTube: não verificados ("sem registro"). Instagram muda de resposta sem aviso; confiança média.

## Achados por nome

| Nome | Produtos/sites existentes (BR e exterior) | INPI (cl. 9, 35, 41, 42) | .com.br | .com | Instagram | Risco | Memorabilidade / autenticidade |
|---|---|---|---|---|---|---|---|
| **Revela** | Nenhum SaaS de fotógrafos achado. Mas há "RevelaWeb" (app brasileiro de revelação/impressão de fotos, 2012, MobileTime), "Revelei" (app iOS de impressão) e a marca @revela ("Modern Molecules for Beauty", 11,8 mil seguidores). Revela é verbo e termo genérico em fotografia. | Sem registro (busca inacessível) | Registrado, vence 03/04/2027, DNS a.sec.dns.br; o site responde com certificado de outro domínio (reveleagora.luzecor.com), possivelmente ligado a impressão de fotos | Site ativo (Squarespace; atividade não identificada) | @revela existe (outra marca) | **Alto** | Alta memorabilidade, bem brasileiro; autenticidade boa, mas termo comum e vizinho de impressão de fotos |
| **Primeira Luz** | Nenhum produto de fotografia ou SaaS achado na busca. Existe site em Portugal (primeiraluz.com redireciona para primeiraluz.pt, atividade não verificada). | Sem registro (busca inacessível) | Registrado, vence 15/06/2027, DNS Wix; página retorna 404 (domínio sem site útil) | Redireciona para primeiraluz.pt (Portugal) | @primeiraluz existe: "Luz & Espiritualidade", 47 seguidores | **Médio** | Muito alta para gestante/newborn (primeira luz = nascimento, primeiro ensaio); autêntico e emocional; 2 palavras, mais longo |
| **Lume** | Vários apps homônimos: "Lume – AI Photo Generator" (iOS), "Lume – Photo Editor & Camera", "Lume-X" (luzes Lume Cube); SaaS listado em saasbrowser (finalidade não verificada). | Sem registro (busca inacessível) | Registrado, vence 09/03/2027, DNS AWS; sem site resolvendo | Site ativo de outro ramo (rede de cannabis, Michigan) | @lume existe (4,2 mil seguidores, perfil pessoal) | **Alto** | Curto e bonito, mas muito comum; disputa direta com apps de foto |
| **Contato** | Palavra genérica ("contato"); .com.br de empresa de cobrança em Curitiba; confundiria com "Fale conosco" e atrapalharia SEO. Inclui o sentido pele a pele do newborn, mas quase nada de marca. | Sem registro (busca inacessível) | Registrado, vence 18/02/2027, ativo (Contato Assessoria de Cobrança) | Sem registro | Sem registro (página não legível) | **Alto** | Memorável pela ideia de pele a pele, mas indistinguível e impossível de proteger por ser genérico |
| **Fotograma** | Nenhum SaaS achado. Termo técnico/genérico da fotografia e do cinema. | Sem registro (busca inacessível) | Registrado, vence 09/01/2027, DNS Wix; sem site útil (404) | Site ativo: comunidade de cinéfilos (críticas de cinema) | @fotograma existe (outro uso, 4,7 mil seguidores) | **Médio-alto** | Bom para fotógrafos em geral, mas frio/técnico e sem calor de família/gestante |
| **Colo** | Nenhum produto de fotografia achado. Nome curtíssimo e afetivo (colo de mãe). | Sem registro (busca inacessível) | Registrado até 12/07/2034, ativo: Colo Brasil (portas e pisos, Mafra-SC) | Sem registro | Sem registro (página não legível) | **Alto** (por domínio e por ser palavra comum) | Altíssima emoção para gestante/newborn; difícil de buscar e proteger |
| **Ateliê de Luz** | Nenhum produto de fotografia. @atelierdeluz é um ateliê de luminárias (1,2 mil seguidores); atelierdeluz.com é portfólio de espaços pedagógicos para crianças. | Sem registro (busca inacessível) | `atelierdeluz.com.br` sem registro (livre em 08/12/2026); variante `atelieluz.com.br` também sem registro | Site ativo de outro ramo (design de espaços de aprendizagem) | @atelierdeluz existe (luminárias) | **Médio** | Evoca estúdio artesanal e acolhedor; ligeiramente longo; confusão com luminárias |
| **Aurora** | Nome extremamente comum; estúdio "Aurora Fotografia" (casamentos) aparece no Casamentos.com.br; nenhum SaaS achado. | Sem registro (busca inacessível), mas é nome muito depositado | Registrado, vence 15/05/2027, ativo (Aurora Fine Brands, loja de alimentos) | Sem registro | @aurora existe (privado, 4,6 mil seguidores) | **Alto** | Bonito, mas genérico em todos os setores |

## Alternativas propostas (nomes novos), verificação só de .com.br

| Nome | .com.br (Registro.br, 08/12/2026) | Observações |
|---|---|---|
| Colinho | Registrado (vencimento listado 10/11/2026, já passado; domínio ainda aparece com status 2, pode estar em período de renovação. Situação indefinida) | Afetivo, mas depende do desfecho do domínio |
| Luzinha | Status 6 (provável leilão/processo especial, termina 16/12/2026; significado do código não confirmado) | Fofo, diminutivo muito brasileiro; INPI/Instagram sem registro |
| Ninho Foto (ninhofoto) | Sem registro (livre) | Bom para newborn; "Ninho" sozinho quase certamente ocupado (não consultado) |
| Ateliê Luz (atelieluz) | Sem registro (livre) | Variante curta do 2º nome |
| Primeiros Dias (primeirosdias) | Registrado, vence 18/10/2027 | Ocupado |
| Lumiar | Registrado, vence 19/09/2027 | Ocupado |

Para as alternativas livres (Ninho Foto, Ateliê Luz) não consultei INPI, redes nem apps: **sem registro**. INFERÊNCIA: servem como reserva, não como substitutas já validadas.

## Classificação dos achados
- FATO (fonte primária): situação dos 13 domínios `.com.br` (Registro.br) e os perfis do Instagram.
- FATO (fonte secundária/terciária): ausência de SaaS de fotógrafos com os nomes, vinda de buscas gerais (prova de ausência é fraca). Confiança média/baixa.
- INFERÊNCIA: os níveis de risco, a leitura do código `status` e a memorabilidade.
- HIPÓTESE: Primeira Luz é registrável em classes 9/42 (cl. 41 e 35 possivelmente também). Validar no INPI manualmente.

## Contradições
- `revela.com.br` aparece no Registro.br com servidores a.sec.dns.br, mas a página abre com certificado de outro domínio (reveleagora.luzecor.com). Considero o Registro.br mais confiável sobre a titularidade; o uso real do domínio ficou sem confirmação.
- `primeiraluz.com.br` está registrado (DNS Wix) mas devolve 404; pode ser domínio parado ou site fora do ar.

## Lacunas e próximos passos
1. **INPI não foi consultado** (https://busca.inpi.gov.br retornou HTTP 503 em 08/12/2026). Passo a passo manual para a fundadora/equipe: (a) abrir https://busca.inpi.gov.br/pePI/ e entrar como "Continuar sem login"; (b) menu "Marca", pesquisa "Básica"; (c) escolher "Radical" e digitar o nome; (d) repetir com "Exata"; (e) conferir resultados com situação "Registro" ou "Pedido" e anotar classe NCL (9 software, 35 gestão/publicidade, 41 serviços fotográficos/educação, 42 SaaS); (f) repetir com variações (Primeira Luz, PrimeiraLuz, 1ª Luz). Se a busca continuar fora do ar, tentar em outro horário.
2. Consultar Google Play, TikTok, Facebook e YouTube (não verificados).
3. Considerar consulta de um advogado/agente de propriedade industrial antes de depositar marca (envolve gasto; exige aprovação do fundador).
4. Verificar WHOIS dos `.com` (apenas site ativo foi observado).

## Recomendação final
1. **Primeira Luz** (preferida): mais autêntico e emotivo para gestante/newborn/família; sem produto concorrente achado; risco médio por domínio `.com.br` já registrado (sem site) e Instagram homônimo pequeno (47 seguidores). Caminho: checar INPI, tentar contato/compra do domínio (exige aprovação), ou usar variante `.app.br`/`primeiraluz.app` (não consultada).
2. **Ateliê de Luz** (reserva): domínio `.com.br` livre; risco médio por confusão com luminárias e design pedagógico.
3. Evitar Lume, Aurora, Contato, Colo e Revela: alto risco de conflito ou nome genérico. Fotograma só se o fundador preferir tom técnico.

Confiança geral: média. Nada foi registrado ou comprado; nenhuma disponibilidade deve ser tratada como garantida antes da checagem do INPI.

## Fontes (URL · publicado em · consultado em)
- Registro.br, endpoint de disponibilidade (primária): https://registro.br/v2/ajax/avail/raw/revela.com.br e demais domínios listados · data não informada · 2026-12-08
- INPI busca de marcas (primária, inacessível, HTTP 503): https://busca.inpi.gov.br/pePI/servlet/MarcaServlet?Action=searchMarca · data não informada · 2026-12-08
- Instagram (perfis públicos): https://www.instagram.com/revela/ , /primeiraluz/ , /lume/ , /fotograma/ , /atelierdeluz/ , /aurora/ · data não informada · 2026-12-08
- Sites dos domínios: https://colo.com.br , https://aurora.com.br , https://contato.com.br , https://lume.com , https://fotograma.com , https://atelierdeluz.com , https://primeiraluz.com · data não informada · 2026-12-08
- MobileTime, RevelaWeb: https://www.mobiletime.com.br/noticias/16/08/2012/empresa-lanca-app-para-revelacao-de-fotos/ · 16/08/2012 · 2026-12-08
- App Store, Revelei: https://apps.apple.com/us/app/revelei/id1330760516 · data não informada · 2026-12-08
- App Store, Lume AI Photo Generator: https://apps.apple.com/app/id6745695248 · data não informada · 2026-12-08
- Casamentos.com.br, Aurora Fotografia: https://www.casamentos.com.br/fotografo-casamento/aurora-fotografia--e266210 · data não informada · 2026-12-08
