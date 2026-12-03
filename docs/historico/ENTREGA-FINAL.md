# Avenida Brasil — entrega consolidada

**Data:** 01/12/2026

## O que o pacote contém

- Projeto original preservado e módulos complementares integrados ao ponto de entrada `index.js`.
- Correções de inicialização, roteamento de interações e botões de FAC/ORG; o comando `npm run direto` também inicia a composição completa.
- Hierarquia sincronizada com Diretor, Coordenador, Supervisor, Administrador, Moderador, Suporte e Aprendiz.
- Bate-ponto com persistência SQLite, bloqueio de dois pontos simultâneos, painel, presença atual e ranking de horas.
- Tickets em seis categorias configuradas, controles de assumir/encerrar, adicionar/remover participante e observação interna.
- Transcripts completos HTML/TXT, pesquisa por ticket/cidadão/atendente, anexos/links de mídia e entrega ao cidadão como anexo HTML no privado. Se a DM falhar, o ticket fica em modo de consulta e tenta disponibilizar o arquivo nele.
- `/alinhamento` e `/retiraralinhamento` com registro e notificação; a equipe remove/restaura whitelist manualmente, conforme solicitado.
- `/embed`, `/adv`, `/ban`, `/resultss`, `/feedback`, `/ver-feedback`, `/dm`, `/say`.
- Feedback automático pós-ticket, relatórios de ponto/tickets e lembretes persistidos em SQLite com recuperação após reinício.
- Sugestões com votos, decisão administrativa e tópico de discussão quando o Discord permitir.
- Boas-vindas configuráveis e painel de status do bot/FiveM.
- Painel `/gerenciar` exclusivo do dono do servidor para IDs de cargos, canais, categorias, configurações FiveM e prazos.
- Webhook de rename autenticado e resource FiveM opcional `resources/avenida_rename_bridge`.
- Migrações SQLite não destrutivas, logs de auditoria, backup local periódico e testes.

## Permissões aplicadas

- Diretor, Coordenador, Supervisor e Administrador: poderes administrativos comuns.
- Moderador: staff/moderação, acesso a tickets comuns e ao canal de logs de moderação; não recebe acesso às categorias Denúncias Staff/Parcerias nem aos comandos de gestão geral.
- Suporte, Recurso de Banimento e Denúncias: staff autorizada a bater ponto.
- Financeiro: cargo Financeiro e Supervisor para cima durante o atendimento. No histórico encerrado preservado, acesso restrito ao cidadão, Diretor e Administrador.
- Denúncias Staff e Parcerias: Supervisor para cima.
- `/gerenciar`: somente o proprietário do servidor Discord.

Os IDs passados pelo proprietário estão aplicados em `config.json` e cobertos por teste automatizado.

## Limitações que dependem do ambiente real

1. O projeto exige Node.js 24 ou superior. O ambiente de análise usou Node.js 22.16.0; por isso não foi possível validar a inicialização final com a versão de produção. `npm ci` também não completou por falta de acesso/cache do pacote `ws`. Rode `npm ci` na VPS com Node 24.
2. Não foi possível autenticar no Discord, registrar slash commands em produção, conferir a existência real dos IDs ou clicar nos painéis dentro do servidor, pois não foram fornecidos token e acesso à VPS.
3. O painel FiveM precisa do endereço/IP e da porta do servidor para exibir valores reais. Sem endpoint acessível, exibe indisponível/offline, sem inventar jogadores ou ping.
4. O webhook de rename só ativa após configurar um segredo forte em `RENAME_WEBHOOK_TOKEN` e instalar o resource FiveM adicional. Sem esse segredo, permanece desligado.
5. Nenhuma escrita automática na whitelist/QBOX foi criada. O alinhamento é manual. A remoção automática de whitelist após saída do Discord também ficou como revisão manual, pois o projeto fornecido não contém resource/esquema de autorização confiável para alterar esse estado.
6. A API do Discord não permite detectar com confiabilidade self-bots humanos; o bot registra apenas contas que o Discord marca como bots.
7. Transcripts não usam nuvem, domínio nem hospedagem web. São arquivos HTML/TXT locais na VPS e anexos entregues pelo Discord; o usuário abre o HTML no navegador. Faça cópia de `data/` para fora da VPS para recuperação contra perda do disco.
8. O painel de gerenciamento cobre os IDs e ajustes principais; alguns destinos de módulos auxiliares exigem reiniciar o bot para recarregar valores que são mantidos em memória.

## Testes feitos nesta entrega

- `npm test`: 32 testes aprovados, 0 falhas.
- `npm run check`: 35 arquivos JavaScript/ESM passaram pela verificação de sintaxe.
- Verificação adicional dos 9 IDs de cargos, 6 IDs de canais e 6 categorias enviados pelo proprietário.
- ZIP verificado após a criação.

Esses resultados são testes locais de lógica/sintaxe, não um teste de produção com Discord, VPS, MySQL ou FXServer.

## Instalação

1. Pare a instância atual e faça backup de `data/`, `.env`, `config.json`, `game-bridge.json` e dos resources atuais.
2. Instale Node.js 24 ou superior na VPS.
3. Extraia o ZIP para a pasta do bot. Preserve a pasta `data/` existente; o ZIP de entrega não a contém.
4. Crie `.env` a partir de `.env.example` e preencha `DISCORD_TOKEN` e `GUILD_ID`. Não compartilhe esse arquivo.
5. Execute `npm ci`, `npm run check` e `npm test`.
6. No Developer Portal, habilite Server Members Intent e Message Content Intent. Presence Intent é opcional e só deve ser habilitado se desejar contagem de staff online.
7. Confira as permissões e a posição do cargo do bot, acima dos cargos que ele precisa gerenciar.
8. Rode `npm run preparar-areas` uma vez para aplicar as permissões privadas. Confira os avisos; isso substitui as sobrescritas dos canais/categorias configurados.
9. Inicie com `npm start`. Os slash commands são sincronizados no evento de conexão.
10. Configure o IP/porta FiveM por `/configurar` e, se desejar rename, configure o segredo e instale `resources/avenida_rename_bridge` seguindo `../README.md`.

O ZIP não inclui `.env`, tokens, `data/`, banco real ou `node_modules`.
