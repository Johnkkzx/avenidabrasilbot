# Auditoria e correções — Avenida Brasil

## Correções aplicadas

1. Criado `.env.example` completo, sem tokens, senhas ou chaves.
2. `npm run diagnostico` agora executa `tools/diagnostico.mjs`, uma checagem offline que não faz login no Discord e não disputa o `bot.pid` do PM2.
3. `src/bot.mjs` também trata `--diagnostico` sem adquirir o lock de produção, sem iniciar webhook e sem abrir login Discord.
4. O handler principal agora encaminha `/menu`, `/painel` e as interações `menu:*`/`panelui:*` para `admin-ui.mjs`.
5. Registrados os comandos que já tinham implementação, mas não estavam no Slash: `configurar`, `reprovar`, `sugestao`, `transcript`, `gerenciar` e `configurar-boas-vindas`.
6. Corrigido o contrato de `/aprovar` e `/reprovar`: os comandos usam o usuário selecionado e o handler localiza a candidatura pendente correspondente.
7. Adicionados testes de contrato para detectar comandos sem handler, handlers sem comando e opções obrigatórias fora de ordem.
8. Removidos os comandos legados duplicados `/criar-painel`, `/editar-painel`, `/paineis` e `/fechar-ticket`. Painéis agora são geridos por `/painel`; tickets são encerrados pelo botão próprio dentro do ticket.

## Contrato auditado

O registro agora contém 27 comandos Slash. O conjunto foi conferido contra os handlers do núcleo (`bot.mjs`), os handlers administrativos (`admin-ui.mjs`) e os handlers estendidos (`extended.mjs`). Também foi verificado que opções obrigatórias não aparecem depois de opções opcionais.

Os componentes `menu:*` e `panelui:*` são encaminhados ao `admin-ui.mjs` antes do roteamento do núcleo, evitando dois listeners disputando a mesma interação.

## Verificação local

O ambiente do Codex desta execução não possui `node.exe`/`npm` no PATH, portanto não foi possível executar `npm run check` e `npm test` aqui. Foram feitos checks estáticos de JSON, contagem balanceada de delimitadores e revisão dos contratos de comandos. Execute os dois comandos na VPS antes de iniciar pelo PM2.

Checks estáticos concluídos: `package.json` e `config.json` válidos; todas as variáveis `process.env.*` usadas pelo código aparecem no `.env.example`; o pacote sanitizado não contém `.env`, `data/` ou `node_modules/`.

## Atualização na VPS

- Faça backup da pasta atual e preserve `.env`, `data/`, `node_modules/` e `game-bridge.json`.
- Substitua os arquivos de código pelo pacote corrigido.
- Rode `npm run check` e `npm test`.
- Rode `npm run diagnostico`; ele não derruba nem duplica o processo PM2.
- Reinicie com `pm2 restart <nome-ou-id>` e confira `data/errors.log`.
