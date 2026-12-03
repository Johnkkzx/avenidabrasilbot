# Configuração do ambiente e dependências — Avenida Brasil

## Valores já definidos

- `GUILD_ID=1567715476761481236` foi preenchido com o ID do servidor informado.
- `ENABLE_PRESENCE_INTENT=false` mantém a contagem de presença desativada por padrão.
- `RENAME_WEBHOOK_HOST=127.0.0.1` e `RENAME_WEBHOOK_PORT=30129` são os padrões locais do webhook de rename.

## Campos que ainda precisam de valor

| Variável | Obrigatória? | Como obter/preencher | Efeito se ficar vazia |
|---|---|---|---|
| `DISCORD_TOKEN` | Sim | Gerar um novo token no Discord Developer Portal e colar somente no `.env` da VPS | O bot não inicia |
| `GAME_BRIDGE_KEY` | Não para o Discord | Gerar uma chave nova de 64 caracteres hexadecimais (`openssl rand -hex 32`) e usar a mesma no resource FiveM compatível | A ponte geral de jogo fica indisponível; o bot Discord continua iniciando |
| `RENAME_WEBHOOK_TOKEN` | Não | Gerar um segredo novo (`openssl rand -hex 32`) e usar o mesmo no `.env` e no `server.cfg` | Rename automático permanece desativado |

## O que não deve ser colocado no `.env`

IDs de cargos, canais, categorias de ticket, mensagens de painéis e permissões ficam no armazenamento de configuração do bot e devem ser administrados pela interface `/menu`. Não foram duplicados no `.env.example`.

Não há configuração MySQL no projeto atual: o banco utilizado pelo bot é SQLite em `data/avenida.sqlite`. Preserve a pasta `data/` ao atualizar o projeto e garanta que o processo tenha permissão de escrita.

O fluxo de alinhamento permanece manual, conforme definido: o bot registra a intimação e a liberação; a equipe retira/restaura a whitelist na base. Portanto, `QBOX_BRIDGE_URL` e `QBOX_BRIDGE_TOKEN` não são necessários para esse fluxo e não foram incluídos no modelo.

## Pendência técnica identificada — Game Bridge / Passaporte

O código `src/game-bridge.mjs` inicia um servidor HTTP local (configurado em `game-bridge.json`) e espera receber requisições do FiveM no endpoint `/avenida-bridge`, autenticadas e cifradas com `GAME_BRIDGE_KEY`. O projeto contém `resources/avenida_qbox_bridge`, mas esse resource usa outro protocolo (`/api`) e outra convar (`avenida_qbox_bridge_token`). Portanto, ele não é automaticamente compatível com o protocolo `game-bridge` usado pelo bot. O código de decisão de passaporte chama `releaseGameToken`; assim, a etapa de liberação de passaporte no jogo depende do resource FiveM correspondente ao `game-bridge` ou de uma adaptação futura, e não será corrigida apenas preenchendo uma chave no `.env`.

Essa pendência é diferente do alinhamento manual e não deve ser apresentada como integração funcionando.

## Configurações do Discord Developer Portal

O código solicita sempre os intents `Guilds`, `GuildMembers`, `GuildMessages` e `MessageContent`. No Developer Portal, habilite os intents privilegiados **Server Members Intent** e **Message Content Intent**. `Presence Intent` só é necessário se `ENABLE_PRESENCE_INTENT=true`.

Convide o bot com os escopos `bot` e `applications.commands`. Conceda apenas as permissões necessárias aos recursos habilitados; em especial, visualizar canais, enviar mensagens, ler histórico, anexar arquivos, inserir links, gerenciar canais, gerenciar cargos e gerenciar apelidos. A posição do cargo do bot deve ficar acima dos cargos que ele precisa atribuir/remover e dos membros cujos apelidos serão alterados.

## Instalação

1. Copie `.env.example` para `.env`.
2. Gere um novo token Discord e preencha `DISCORD_TOKEN` diretamente na VPS.
3. Preserve o `GUILD_ID` já preenchido.
4. Deixe as integrações opcionais vazias até instalar e configurar os respectivos resources.
5. Use Node.js 24 ou superior, execute `npm ci` e depois `npm test` e `npm run check`.
6. Inicie com `npm start`.

Não compartilhe o `.env` nem o inclua em ZIPs de entrega.
