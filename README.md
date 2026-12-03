# Avenida Brasil — Bot Discord

## Inicialização

- Requisito: **Node.js 24 ou superior**.
- Instale as dependências: `npm ci`.
- Copie `.env.example` para `.env` e preencha `DISCORD_TOKEN`. O `GUILD_ID` do servidor Avenida Brasil já vem no modelo.
- Inicie: `npm start`.
- Valide sintaxe: `npm run check`.
- Rode os testes: `npm test`.
- Rode o diagnóstico conectado: `npm run diagnostico`.
- Aplique as permissões privadas após conferir os canais: `npm run preparar-areas`.

No Discord Developer Portal, habilite **Server Members Intent** e **Message Content Intent**. Habilite **Presence Intent** somente se for usar a contagem de presença e tiver definido `ENABLE_PRESENCE_INTENT=true`. Conceda ao bot as permissões necessárias para os recursos usados: Gerenciar canais, Gerenciar cargos, Ver canais, Enviar mensagens, Ler histórico, Anexar arquivos, Inserir links, Gerenciar mensagens e Banir membros para o anti-spam. O cargo do bot deve ficar acima dos cargos que ele precisa atribuir ou gerenciar.

## Regra principal: `/painel` e `/menu` têm funções diferentes

- **`/painel`** é a única central para criar, editar, excluir e listar mensagens de painéis. O fluxo é: escolher a funcionalidade → escolher o canal pelo seletor nativo do Discord → personalizar título/descrição/cor/rodapé → publicar. Não é necessário digitar IDs.
- **`/menu`** configura os IDs por função. Exemplo: Canais → Bate-ponto → selecionar o canal desejado no seletor do Discord. Também permite escolher cargos por seletor de cargos e categorias de ticket por seletor de categorias. Não é uma ferramenta para publicar painéis.
- Nenhum módulo publica painéis automaticamente quando o bot inicia. Módulos como Bate-ponto, Trabalhos, Empresas, Organizações, Comunidades, Central de Logs, Anti-spam, Status do Bot e fila da Allowlist apenas atualizam mensagens que já foram criadas pelo `/painel`.
- A fila de avaliação da Allowlist também é um tipo de painel: **`Fila de avaliação da allowlist`**. Crie-a pelo `/painel` e selecione o canal privado de avaliação. As candidaturas e os botões de assumir, ver respostas, aprovar e reprovar são atualizados nessa mesma mensagem.
- Na primeira inicialização desta versão, a migração V6 remove somente mensagens antigas registradas como painéis do bot, as cinco mensagens antigas da fila de avaliação que estejam registradas e a mensagem antiga da Central de Logs quando seu ID estiver registrado. Não apaga canais, tickets, transcripts, registros ou histórico. Mensagens antigas não registradas não são apagadas indiscriminadamente.

## Comandos Slash

- **Painéis e configuração:** `/painel`, `/menu`, `/configurar`, `/diagnostico`, `/backup`.
- **Allowlist:** `/aguardar-avaliacao`, `/aprovar`, `/reprovar`.
- **Alinhamento manual:** `/alinhamento`, `/retiraralinhamento`. O bot intima e registra; a staff remove/restaura a whitelist manualmente no servidor.
- **Punições registradas somente no Discord:** `/adv`, `/ban`, `/resultss`. Não executam banimento ou punição no FiveM.
- **Staff e comunicação:** `/feedback`, `/ver-feedback`, `/embed`, `/dm`, `/say`.
- **Lembretes:** `/lembrete`, `/lembretes`, `/cancelar-lembrete`.
- **Relatórios e sugestões:** `/relatorio-ponto`, `/relatorio-tickets`, `/sugestao`.

Gerenciamento de tickets, votação de sugestões, ponto, hierarquia, avaliação de allowlist e outras ações que já possuem botões continuam sendo feitas pelos painéis e componentes, não por comandos redundantes. Não existe comando de consulta de transcript.

## Tickets e transcripts

O painel **Abertura de tickets** apresenta seis opções: Suporte, Financeiro, Recorrer Banimento, Denúncias, Denúncias Staff e Parcerias. O bot cria o ticket na categoria configurada no `/menu` e aplica as permissões definidas para cada tipo.

Ao encerrar um ticket:

1. O bot salva todas as mensagens, anexos e embeds em HTML e TXT localmente.
2. Tenta publicar o resumo e os arquivos no canal de histórico da staff configurado.
3. Faz uma única tentativa de enviar o arquivo ao cidadão por DM.
4. Se a DM estiver bloqueada ou falhar, não envia transcript como fallback dentro do ticket.
5. O canal do ticket é excluído. Se o Discord negar a exclusão por falta de permissão, o bot tenta remover a visualização do cidadão e renomear o canal como encerrado.

Os embeds dentro do transcript são renderizados visualmente com título, descrição, campos, imagem e rodapé; o conteúdo não é despejado como JSON bruto. Os arquivos ficam em `data/transcripts/` e nos backups locais. Não há domínio ou hospedagem externa. Se o canal de histórico estiver indisponível, o arquivo permanece no armazenamento local da VPS.

## Logs

Os logs operacionais no Discord são enviados como embeds padronizados, com título da ação, responsável, membro afetado, data/hora, detalhes e cor por categoria. Os eventos ficam também no SQLite para auditoria. O arquivo `data/errors.log` é um registro técnico legível para falhas internas; ele não é o painel de auditoria do Discord.

A Central de Logs da Cidade é outro recurso: consulta dados recebidos do resource FiveM e apresenta resultados em embeds, com exportação legível em TXT. A publicação do painel da Central de Logs é feita pelo `/painel`.

## Arquivos e persistência

- `index.js`: ponto de entrada; carrega os módulos sem publicar painéis.
- `src/bot.mjs`: comandos, tickets, allowlist, alinhamento, logs e roteamento principal.
- `src/admin-ui.mjs`: implementação das interfaces `/painel` e `/menu`.
- `src/commands.mjs`: registro dos comandos Slash.
- `src/ui.mjs`: embeds e componentes comuns.
- `src/store.mjs`: armazenamento SQLite, configurações e auditoria.
- `src/staff-ponto.mjs`, `src/jobs.mjs`, `src/businesses.mjs`, `src/organizations.mjs`, `src/communities.mjs`, `src/city-logs.mjs`, `src/anti-spam.mjs`: módulos auxiliares; todos usam renderizadores chamados pelo `/painel`.
- `resources/avenida_rename_bridge/`: resource FiveM para encaminhar pedidos de alteração de apelido no Discord.
- `data/`: criada durante a execução; contém SQLite, transcripts, logs e backups. Preserve essa pasta ao atualizar o projeto.

As configurações dos IDs são persistidas no SQLite e são alteradas pelo `/menu`. O `config.json` fornece valores iniciais/fallbacks; não espalhe IDs por arquivos JavaScript. O `.env` contém somente segredos e opções de processo; nunca o compartilhe.

## `.env` e integrações

- `DISCORD_TOKEN`: obrigatório; use um token novo. O token anteriormente exposto deve ser revogado.
- `GUILD_ID`: ID do servidor; vem preenchido no `.env.example`.
- `ENABLE_PRESENCE_INTENT=false`: padrão seguro.
- `GAME_BRIDGE_KEY`: mantenha vazio até instalar um resource FiveM compatível com `src/game-bridge.mjs`; somente gerar a chave não ativa a integração.
- `RENAME_WEBHOOK_HOST=127.0.0.1` e `RENAME_WEBHOOK_PORT=30129`: endereço local padrão do webhook de rename.
- `RENAME_WEBHOOK_TOKEN`: mantenha vazio até gerar um segredo novo e configurar o mesmo segredo no `server.cfg` do resource `avenida_rename_bridge`.

O bot usa SQLite em `data/avenida.sqlite`; não precisa de senha MySQL. O alinhamento não integra com QBOX/whitelist: a staff faz as operações manualmente, conforme definido pelo proprietário.

## Segurança e atualização

Antes de atualizar, pare o processo e faça backup de `data/`, `.env`, `config.json` e `game-bridge.json`. Substitua os arquivos do projeto sem apagar `data/`. Não rode duas cópias do bot ao mesmo tempo. Após atualizar, execute `npm ci`, `npm test`, `npm run check` e `npm start`.

Para instalar o resource de rename, copie `resources/avenida_rename_bridge` para os resources do FXServer, configure o segredo em `RENAME_WEBHOOK_TOKEN` no bot e em `set avenida_rename_secret "MESMO_SEGREDO"` no `server.cfg`, então adicione `ensure avenida_rename_bridge`. O script de cadastro deve chamar o evento servidor `avenida:renameDiscord` com o ID real do Discord e o novo apelido. Nunca exponha o webhook HTTP diretamente à internet; mantenha-o na rede local/privada ou use proxy HTTPS.

A revisão detalhada desta entrega está em `docs/AJUSTES-PAINEL-MENU-LOGS-TRANSCRIPT.md`. Relatórios históricos de versões anteriores estão em `docs/historico/`; eles não substituem as instruções atuais deste README.
