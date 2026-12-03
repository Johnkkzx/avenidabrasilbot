> **Documento histórico:** este relatório registra uma etapa anterior do projeto. Para instruções e estado atual, consulte `../ENTREGA-FINAL.md` e `../../README.md`.

# Auditoria técnica — Avenida Brasil Discord Bot

**Data:** 01/12/2026  
**Escopo desta entrega:** comparação do RAR original (29 arquivos) com a base de trabalho, preservação dos arquivos originais, correção de inicialização/roteamento de interações, hierarquia dinâmica, acesso ao bate-ponto e proteção de permissões/segredos. A entrega mantém todos os arquivos encontrados no RAR e acrescenta `.env.example`, testes e documentação de auditoria.

## 1. O que existe na base analisada

- Bot Node.js em ES Modules, Discord.js 14.27.0.
- Persistência local SQLite (`data/avenida.sqlite`) implementada em `src/store.mjs`.
- Allowlist Discord por perguntas, aprovação/reprovação, painel de passaporte/liberação e ponte HTTP autenticada com o FiveM.
- Tickets privados com assumir, notificar, fechar e avaliação simples.
- Painéis de comunidades, organizações, empresas, trabalhos, logs de cidade, antispam e bate-ponto.
- Backups SQLite locais e registros de auditoria.

## 2. Problemas confirmados na base

1. O painel de hierarquia estava explicitamente em manutenção em `src/ui.mjs`; não listava cargos nem membros.
2. Os handlers de comunidade, organização e empresa buscavam o membro pela API antes de tratar a interação. Além disso, o roteador principal também recebia esses custom IDs e podia responder ao mesmo componente em paralelo (inclusive com a resposta genérica de inicialização). Isso criava concorrência entre listeners e risco de interação já respondida.
3. O script alternativo `npm run direto` chamava apenas `src/bot.mjs`, deixando de instalar os módulos de comunidades, organizações, empresas, trabalhos, logs, antispam e bate-ponto.
4. `logs` e `ticketHistory` tinham o mesmo ID no `config.json`. Em `preparePrivateAreas()`, o processamento do canal como `ticketHistory` podia sobrescrever a política de `logs` e conceder acesso ao Suporte.
5. `game-bridge.json` continha uma chave de integração em texto claro. A chave foi removida deste pacote; a ponte agora exige `GAME_BRIDGE_KEY` no ambiente.
6. Scripts de manutenção com chamadas REST externas eram importados automaticamente durante a inicialização, misturando migrações/publicações administrativas com o boot normal do bot.
7. A configuração de cargos da staff só trazia IDs padrão para Direção, Administração e Suporte. Coordenação, Supervisão e Moderação estavam opcionais e não tinham IDs no `config.json`.

## 3. Correções aplicadas nesta etapa

- `/hierarchy` (painel `hierarchy`) passa a montar a lista pela API/cache atual de cargos e membros: Direção, Administração, Coordenação, Supervisão, Moderação e Suporte.
- O painel é atualizado quando membros entram/saem e quando seus cargos mudam.
- Cargos sem ID ou cujo ID não existe são sinalizados no próprio painel e no diagnóstico. Nenhum ID foi inventado.
- Os handlers FAC/ORG/Empresas aceitam os formatos de roles do payload de interação e do `GuildMember`, evitando uma busca REST redundante antes de responder. O roteador principal agora ignora explicitamente os namespaces delegados (`community`, `organization`, `business`, `staffponto`, `jobs`, `citylog`), evitando dupla resposta e corrida de listeners. Trabalhos e Central de Logs também verificam as roles pelo payload recebido, sem chamada REST antes do primeiro ACK; consultas demoradas revalidam acesso depois do defer.
- Os cargos adicionais autorizados a bater ponto podem ser informados por `STAFF_ROLE_IDS`, lista separada por vírgulas. Os cargos individuais já existentes também continuam aceitos.
- Se `logs` e `ticketHistory` forem o mesmo canal, a rotina de preparação mantém a política mais restritiva de logs e não concede acesso ao Suporte nesse canal compartilhado.
- `npm run direto` agora inicia o mesmo ponto de entrada composto que `npm start`.
- Scripts que alteram painéis/canais foram retirados do boot automático e passaram a comandos explícitos: `npm run migrar-identidade`, `npm run publicar-proposta` e `npm run reparar-imagem-allowlist`.
- A ponte deixa de procurar chave no JSON. Configure a mesma chave forte em `GAME_BRIDGE_KEY` e no resource FiveM correspondente.
- Adicionados testes para a leitura de cargos de interações e autorização por cargos.

## 4. Funcionalidades solicitadas que ainda NÃO estão implementadas

Esta etapa não declara o bot completo. Permanecem pendentes:

- `/embed` com interface modal completa; `/dm`; `/say`.
- `/alinhamento` e `/retiraralinhamento` integrados a uma whitelist individual real do QBOX.
- Adv/ban/resultss e feedback administrativo completos.
- Feedback automático por ticket com métricas por atendente.
- Transcripts HTML/TXT com página web, URL protegida e armazenamento em nuvem.
- Área de pesquisa e consulta de transcripts para staff.
- Relatórios de bate-ponto diários, semanais e mensais.
- Hierarquia com cargos completos: depende dos IDs de Coordenação, Supervisão e Moderação (e quaisquer patentes intermediárias).
- Sistema geral de lembretes arbitrários e persistentes.
- Boas-vindas configuráveis pelo Discord.
- Painel de status do bot com métricas periódicas; status FiveM completo com ping e horário de RR.
- Sistema de sugestões com votação e discussão.
- Painel proprietário de gerenciamento de todas as configurações.
- Webhook de rename e notificações privadas adicionais.
- Cobertura de logs de auditoria para todos os eventos solicitados.

## 5. Limites da integração FiveM/QBOX

O pacote analisado **não contém um resource FiveM**, `server.cfg`, arquivo de configuração do `qbx_core`, schema MySQL nem dump das tabelas de whitelist. O `package.json` também não contém driver MySQL. A ponte atual é um protocolo HTTP próprio que usa tokens `AB-...`, tabelas SQLite (`game_tokens` e `game_decisions`) e decisões pendentes; isso não comprova integração com `server.whitelist`, `server.whitelistPermission`, ACE ou `exports.qbx_core:IsWhitelisted(source)`.

Por segurança, não foi criado um bloqueio individual fictício nem uma alteração direta em tabelas desconhecidas. A implementação QBOX requer inspeção do resource de whitelist real, do `server.cfg` e do schema antes de qualquer mutação.

## 6. Limites de transcript/armazenamento

O ticket atual salva um arquivo TXT local em `data/transcripts/` e tenta anexá-lo ao canal de histórico. Não existe armazenamento externo, site de visualização, URL autenticada nem exportação HTML na base analisada. Um volume persistente da VPS pode preservar arquivos locais, mas não equivale ao armazenamento em nuvem e não satisfaz sozinho o requisito de URL segura após migrações/reinstalações.

## 7. Testes executados

- `node tools/check-syntax.mjs`: 25 arquivos JavaScript/ESM validados.
- `node --test tests/*.test.mjs`: 14 testes aprovados.
- Não foi possível validar o login real, publicação de comandos, permissões reais, MySQL, APIs FiveM ou QBOX sem credenciais e os arquivos do servidor.
- O ambiente de análise está em Node.js 22.16.0, enquanto o `package.json` declara Node.js >=24.0.0. A instalação de `discord.js` via `npm ci` não terminou dentro da janela disponível; portanto, a inicialização integrada não foi testada aqui.

## 8. Dados necessários para continuar

1. IDs de cargos: Coordenação, Supervisão, Moderação e todos os cargos que devem bater ponto. Use `COORDINATOR_ROLE_ID`, `SUPERVISOR_ROLE_ID`, `MODERATOR_ROLE_ID` e `STAFF_ROLE_IDS`.
2. Um ID separado para `channels.ticketHistory`; atualmente ele é igual ao canal `logs`.
3. Resource(s) de whitelist do FiveM/QBOX, `server.cfg` (sem tokens/segredos), `qbx_core` versionado e trechos de configuração que mostrem `server.whitelist` e `server.whitelistPermission`.
4. Schema SQL das tabelas de identidade/whitelist e como o servidor vincula Discord ID, license/identifier e ID do jogador. Envie schema sem dados pessoais de jogadores.
5. Para transcript em nuvem: provedor escolhido (S3 compatível, Cloudflare R2 ou outro), domínio HTTPS e variáveis de acesso configuradas somente no `.env` da VPS. Não envie segredo aqui.

## 9. Segurança para a atualização

- O pacote de saída não inclui `.env`, banco de dados, pasta `data/` nem credenciais.
- A chave que antes aparecia em `game-bridge.json` foi retirada. Como ela constava na versão anterior do pacote, recomenda-se rotacioná-la no bot e no resource FiveM antes de usar a nova versão.
- Faça backup de `data/`, `.env`, `config.json` e resource FiveM antes da atualização.
