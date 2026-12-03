# Correção do erro `c?.isTextBased is not a function`

## Causa identificada

Durante a configuração inicial, `channels.review` ainda está vazio. O carregamento anterior chamava `refreshReview()` mesmo sem um canal definido. O helper de canais então chamava `guild.channels.fetch()` com ID vazio; nessa situação o Discord.js pode devolver uma coleção de canais, e não um canal individual. O código tentava chamar `isTextBased()` nessa coleção e interrompia a inicialização.

O canal público da allowlist também podia estar vazio. Agora essa função é simplesmente ignorada até que o canal e o cargo Visitante sejam configurados pelo `/menu`.

## O que foi corrigido

- Validação do ID antes de chamar `guild.channels.fetch()`.
- Verificação defensiva de `isTextBased` e `send` antes de tratar um objeto como canal.
- Atualização da fila de revisão ignorada até existir `channels.review`.
- Publicação/preparação do painel público de allowlist ignorada até existir um canal válido e o cargo Visitante.
- Diagnóstico agora informa os campos de avaliação e allowlist que faltam.
- O anti-spam permanece desativado com aviso se o ID salvo não corresponder a um canal de texto; não derruba o bot.

## Testes locais

- `npm test`: 37 testes aprovados.
- `npm run check`: sintaxe validada em 38 arquivos JavaScript/ESM.

A conexão real com Discord não foi testada neste ambiente.

## Instalação

1. Pare o bot no terminal.
2. Faça uma cópia da pasta `data` e do `.env` atual.
3. Substitua os arquivos do projeto pelos arquivos desta versão, preservando `data` e `.env`.
4. Na pasta do projeto, execute `npm ci`.
5. Execute `npm test` e `npm run check`.
6. Inicie com `npm start`.

Não é necessário preencher todos os IDs antes de iniciar. Os módulos que dependem de IDs opcionais permanecem desativados até serem configurados no `/menu`.
