# Ajustes do painel, menu, logs e transcripts

## Separação de responsabilidades

- `/painel`: único ponto para criar, editar, excluir e listar mensagens de painéis.
- `/menu`: configura a função que será vinculada a um cargo, canal ou categoria. O administrador escolhe a função primeiro e seleciona o recurso usando o seletor nativo do Discord; não precisa copiar IDs.
- Os módulos de Bate-ponto, Hierarquia, Allowlist, Status, Empresas, Organizações, Comunidades, Trabalhos, Central de Logs e Anti-spam não publicam mensagens automaticamente ao iniciar. Eles atualizam somente mensagens registradas pelo `/painel`.

## Painéis antigos

Na primeira inicialização desta versão, a migração `legacyPanelCleanupV6` tenta remover mensagens antigas que estão registradas na tabela `panels`, desde que tenham sido enviadas pelo próprio bot. Também remove mensagens antigas da fila de allowlist e da Central de Logs quando os IDs de mensagem e canal estão registrados e verificáveis.

A migração não apaga canais, tickets, conversas, transcripts, punições, horas de ponto, candidaturas ou dados do SQLite. Ela não varre canais inteiros nem apaga mensagens não identificadas como painéis, para evitar excluir mensagens normais ou registros importantes. Mensagens antigas sem registro no banco precisam ser identificadas manualmente antes de qualquer remoção.

## Logs

Os registros enviados ao Discord são embeds com título de ação, cor por categoria, responsável, membro afetado, data e campos com rótulos legíveis. Objetos JSON serializados recebidos como detalhe são convertidos em campos legíveis sempre que possível. O arquivo local `data/errors.log` mantém detalhes técnicos das falhas, sem expor tokens conhecidos.

A Central de Logs da cidade apresenta registros de inventário e eventos FiveM em embeds e exportações TXT com nomes de campos amigáveis; não despeja o objeto JSON bruto no painel.

## Encerramento de ticket

1. O bot gera e salva HTML/TXT em `data/transcripts/`.
2. Tenta anexar os arquivos ao canal de histórico de staff configurado.
3. Faz uma tentativa de envio por DM ao cidadão.
4. Se a DM falhar, não publica o transcript no canal do ticket e não tenta outro destino público para o cidadão.
5. Exclui o canal do ticket. Se a permissão de exclusão for negada pelo Discord, remove a visualização do cidadão e renomeia o canal para encerrado.

## Listagem de painéis

A lista do `/painel` mostra nome/tipo, canal, situação, ID da mensagem, responsável pela criação e data, quando esses metadados existem. IDs crus dos canais não são exibidos; o canal é mostrado como menção do Discord.

## Atualização

1. Pare o bot.
2. Faça backup de `data/`, `.env` e `config.json`.
3. Substitua os arquivos do projeto pelos desta versão, sem apagar `data/` nem `.env`.
4. Com Node.js 24+, execute `npm ci`, `npm run check`, `npm test` e `npm start`.
5. A migração V6 será executada no primeiro início após a atualização. Confira a linha `[Painéis] Limpeza inicial` no log.
6. Recrie os painéis desejados exclusivamente por `/painel`.

## Limitações da validação desta entrega

A análise e os testes sem Discord foram feitos localmente. Não houve login real no servidor do usuário nem exclusão real de mensagens durante a preparação desta entrega. O projeto exige Node.js 24 ou superior; o ambiente de análise utilizado para a verificação possui Node.js 22.16 e o pacote `discord.js` não estava instalado completamente. Por isso, a suíte que importa `discord.js` e o teste de execução em produção não puderam ser concluídos aqui.
