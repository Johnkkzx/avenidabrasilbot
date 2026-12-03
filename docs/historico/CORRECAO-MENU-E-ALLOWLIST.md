# Correção do /menu e fluxo individual da allowlist

## /menu — timeout ao escolher canal/cargo

As interações de `ChannelSelectMenu` e `RoleSelectMenu` do `/menu` agora recebem `deferUpdate()` antes da busca REST do membro. O resultado é editado na mesma resposta já reconhecida, evitando que a busca de membro consuma o prazo de 3 segundos do Discord.

## Allowlist — fluxo esperado

1. O jogador preenche o questionário no canal privado individual.
2. Ao concluir, o bot cria uma candidatura no SQLite e publica uma mensagem individual no canal configurado em `channels.review`.
3. A mensagem mostra perguntas e respostas, com um TXT anexo contendo o questionário integral para respostas longas.
4. A staff pode assumir, aprovar para entrevista ou reprovar.
5. Ao aprovar a primeira etapa, o bot atribui `roles.waitingInterview`, remove `roles.visitor` quando configurado, apaga a mensagem individual e registra um embed em `channels.allowlistLogs`.
6. Após a entrevista, `/aprovar usuario:<membro>` realiza a aprovação final, atribui `roles.citizen`, remove `roles.waitingInterview` e `roles.visitor` quando configurados e registra o resultado nos logs da allowlist.
7. Ao reprovar, a mensagem individual é removida, a decisão é registrada nos logs da allowlist e o jogador é notificado por DM quando possível.

Não existe mais painel agregado `Fila de allowlist` no catálogo do `/painel`. Uma migração V7 remove somente o painel agregado antigo registrado e as mensagens de fila cujos IDs já estavam registrados em `reviewSlots`; mensagens de usuários e inscrições individuais não são apagadas.

## Banco de dados

A migração SQLite adiciona `review_channel_id` e `review_message_id` à tabela `applications`, sem recriar nem apagar a tabela. A criação de sessão usa nomes explícitos de colunas para continuar compatível com as colunas adicionadas por migrações anteriores.

## Configurações necessárias

- `/menu` → Canais → Análise da allowlist: canal privado onde cada inscrição será publicada.
- `/menu` → Canais → Logs da allowlist: canal onde ficam os resultados.
- `/menu` → Cargos → Aguardando entrevista: cargo da primeira aprovação.
- `/menu` → Cargos → Cidadão: cargo da aprovação final.
- `/menu` → Cargos → Visitante: cargo removido ao aprovar para entrevista/finalizar, quando configurado.

## Preservação

O pacote não inclui `.env` nem banco `data/avenida.sqlite`. Na atualização, mantenha a pasta `data/` da instalação atual e o `.env` existente. Não substitua o banco por um banco vazio.
