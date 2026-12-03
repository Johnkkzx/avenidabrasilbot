> **Documento histórico:** este relatório registra uma etapa anterior do projeto. Para instruções e estado atual, consulte `../ENTREGA-FINAL.md` e `../../README.md`.

# Avenida Brasil — Relatório da etapa 3

**Data:** 01/12/2026  
**Escopo:** completar comandos e módulos administrativos solicitados, endurecer privacidade, configuração persistente, reminders e integrar rename opcional.

## Implementado nesta etapa

- `/embed`, `/adv`, `/ban`, `/resultss`, `/feedback`, `/ver-feedback`, `/dm`, `/say`.
- `/lembrete`, `/lembretes`, `/cancelar-lembrete`, com persistência SQLite, recuperação após reinício, retentativas com backoff e estado final de falha após cinco tentativas.
- Sugestões com publicação, voto único por usuário (o voto pode ser trocado/removido), decisão de gestão e tópico de discussão quando disponível.
- Consulta de transcript por ticket, cidadão ou atendente, filtrando os resultados pela permissão de leitura da categoria.
- Relatórios de ponto, tickets e avaliações individuais.
- Boas-vindas configuráveis, imagem/miniatura locais na VPS e variáveis de mensagem.
- Painel de gerenciamento exclusivo do proprietário para cargos, canais, categorias, dados de conexão FiveM e prazos.
- Status automático do bot e correção da consulta FiveM: usa o endereço configurado mesmo sem `statusEndpoint`, medindo latência real e validando JSON dos endpoints.
- Webhook de rename opcional com bearer token forte, limite de requisição, validação de payload e resource server-side `avenida_rename_bridge`.
- Feedback pós-ticket com alternativa de avaliação no canal encerrado quando a DM falha e o canal continua disponível.
- Migração não destrutiva da tabela de lembretes para tentativas/retentativas.
- Proteção das ações do painel de proprietário para que somente o dono do servidor possa abrir seletores e salvar alterações.
- Validações de cargo agora aceitam tanto `GuildMember.roles.cache` quanto `roles[]` no payload de interações, incluindo a pesquisa segura de transcripts.
- Alterações de cargos/categorias e canais privados pelo painel do proprietário reaplicam as permissões automaticamente; mudanças em destinos de módulos auxiliares exigem reiniciar o bot.
- Correção do texto do guia de comandos e da ordem hierárquica (Diretor a Aprendiz).

## Matriz de permissões usada

- Diretor, Coordenador, Supervisor e Administrador têm os mesmos poderes administrativos comuns; o cargo Moderador permanece como staff de atendimento/moderação, sem acesso aos comandos de gestão geral. Mantém acesso ao canal de logs de moderação e a tickets comuns, mas não a Denúncias Staff/Parcerias nem ao painel do proprietário.

- Suporte, recurso de banimento e denúncias comuns: staff com cargo de ponto e gestão.
- Financeiro: cargo Financeiro e gestão Diretoria/Coordenação/Supervisão para visualização do atendimento; após encerrado e mantido, somente o cidadão e Direção/Administração têm acesso ao histórico.
- Denúncias Staff e Parcerias: Diretor, Coordenador e Supervisor.
- Comandos de punições: cargo `staffPoint` ou Administrador nativo do Discord; são registros administrativos no Discord, sem ação no FiveM.
- `/gerenciar`: somente o proprietário do servidor Discord.
- Logs gerais/histórico financeiro: Direção e Administração; logs de moderação ficam no canal específico.

## IDs aplicados

Os cargos, canais e seis categorias definidos pelo usuário estão em `config.json` e cobertos por `tests/config-ids.test.mjs`. IDs de usuário não foram inventados.

## Testes executados

- `node tools/check-syntax.mjs`: 35 arquivos JavaScript/ESM validados.
- `npm test`: 32 testes aprovados, 0 falhas.
- Teste de configuração: defaults, banco e ambiente são mesclados sem perder objetos aninhados.
- Teste de data de lembrete: horário de Brasília, ISO com fuso e datas impossíveis.
- Testes HTTP do rename webhook: rejeita bearer inválido e payload malformado; aceita payload válido e chama callback; rejeita segredo fraco.
- Testes de política de tickets e IDs.

## Limitações / dependências externas

1. O ambiente de análise executa Node.js 22.16.0; o projeto exige Node.js 24 ou superior por usar `node:sqlite`. `npm ci` não terminou no ambiente devido a timeout de rede e a pasta `node_modules` local está incompleta. A pasta não é incluída no ZIP. Execute `npm ci` com Node 24 na VPS.
2. Não foi possível iniciar sessão real no Discord, publicar slash commands, testar permissões reais, nem confirmar as configurações de Developer Portal sem DISCORD_TOKEN e acesso ao servidor.
3. O FiveM não foi acessado. O status só funcionará quando o endereço/endpoints estiverem acessíveis pela VPS. Rename requer segredo configurado e caminho de rede entre FXServer e webhook.
4. Transcripts são arquivos locais HTML/TXT e anexos Discord, sem hospedagem pública ou nuvem, conforme solicitado. Fazer backup de `data/` fora da VPS é responsabilidade operacional necessária.
5. QBOX/whitelist não recebe alteração automática. Alinhamento é registro e notificação; a staff remove e restaura manualmente.
6. O sistema não classifica self-bots: a API do Discord não oferece evidência confiável para isso; registra apenas contas que o Discord identifica como bot.
7. Integração de rename depende de `RENAME_WEBHOOK_TOKEN` e da instalação do resource FiveM adicional. Sem segredo, o listener permanece desligado.

## Instalação na VPS

1. Fazer backup de `data/`, `.env`, `config.json`, `game-bridge.json` e resources atuais.
2. Instalar Node.js 24 ou superior.
3. Extrair o ZIP sem substituir a pasta `data/`; criar `.env` a partir de `.env.example`.
4. Preencher `DISCORD_TOKEN`, `GUILD_ID` e a chave `GAME_BRIDGE_KEY` caso use a ponte FiveM existente.
5. Executar `npm ci`, `npm run check` e `npm test`.
6. No Developer Portal, habilitar **Server Members Intent** e **Message Content Intent**. Para staff online em status, habilitar também **Presence Intent** e definir `ENABLE_PRESENCE_INTENT=true`.
7. Confirmar permissões do bot: View Channels, Send Messages, Read Message History, Manage Channels, Manage Roles, Manage Messages, Attach Files e Embed Links (conforme sistemas usados). Colocar cargo do bot acima dos cargos que ele gerencia.
8. Rodar `npm run preparar-areas` uma vez para aplicar políticas de canais/categorias. Conferir a saída e executar `/diagnostico` após iniciar.
9. Iniciar com `npm start` e manter via PM2/systemd conforme o gerenciamento da VPS.
10. Publicar painéis em canais corretos com `/painel` quando necessário. Os slash commands são sincronizados ao evento `ClientReady`.

O pacote não contém tokens, `.env`, banco real, `data/` ou `node_modules`.
