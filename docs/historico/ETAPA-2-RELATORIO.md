> **Documento histórico:** este relatório registra uma etapa anterior do projeto. Para instruções e estado atual, consulte `../ENTREGA-FINAL.md` e `../../README.md`.

# Avenida Brasil — relatório da etapa 2

Data: 01/12/2026

## Configurações aplicadas

- Hierarquia centralizada no `config.json`: Diretor, Coordenador, Supervisor, Administrador, Moderador, Suporte e Aprendiz.
- Cargo `staffPoint` configurado para os membros autorizados a registrar expediente.
- Cargo `finance` configurado para acesso aos tickets Financeiro.
- Painel de hierarquia: `1577114443299561645`.
- Painel de bate-ponto: `1577114449691549726`.
- Painel de abertura de tickets: `1577114679250132992`.
- Histórico de tickets: `1577425250029670582`.
- Log geral: `1577425353025134824`.
- Logs da moderação: `1577114706311643226`.
- As seis categorias e seus IDs foram configurados no objeto `channels.ticketCategories`.

## Permissões de tickets

- Suporte, Recorrer Banimento e Denúncias: gestão e membros autorizados a bater ponto.
- Financeiro: cargo Financeiro e gestão durante o atendimento.
- Denúncias Staff e Parcerias: cargos de gestão (Direção, Coordenação, Supervisão e Administração).
- O log geral foi restringido a Diretor e Administrador.
- O histórico comum de tickets fica acessível à staff autorizada a bater ponto e à gestão.
- Financeiro, Denúncias Staff e Parcerias não são publicados no histórico amplo. Seus registros seguem para o log restrito de gestão; os canais de Denúncias Staff e Parcerias permanecem arquivados para acesso dos cargos autorizados. Se um canal Financeiro precisar permanecer aberto para preservar anexo ou permitir que o cidadão consulte o transcript, o acesso é reduzido a Diretor/Administração e ao próprio cidadão.

## Alinhamento manual

- `/alinhamento` registra cidadão, ID FiveM, motivo, responsável e horário; envia intimação por DM e grava auditoria.
- `/retiraralinhamento` registra responsável, observação e horário da conclusão; envia notificação de liberação.
- Nenhum desses comandos altera QBOX, ACE, tabelas de whitelist ou dados de personagem. A staff precisa remover/restaurar a whitelist manualmente antes de usar o comando de conclusão.

## Transcripts sem serviço em nuvem

- O encerramento gera `data/transcripts/ticket-N.html` e `ticket-N.txt`.
- O HTML é enviado por DM ao cidadão como anexo para abrir no navegador. Se não couber no limite de envio, o TXT é usado como alternativa.
- Se a DM não for entregue, o canal permanece em modo somente leitura e o arquivo compatível é anexado ali, quando possível.
- Os arquivos locais são incluídos nos backups de `data/backups/transcripts/`.
- Não há domínio, site público, bucket em nuvem ou link público. O acesso do cidadão é pelo anexo privado do Discord; a cópia persistente fica na VPS.

## Verificações desta etapa

- `node tools/check-syntax.mjs`: 28 arquivos JavaScript/ESM validados.
- `npm test`: 24 testes aprovados, 0 falhas.
- Testes incluem os IDs fornecidos, seis categorias, autorização por categoria, separação de logs sensíveis e papéis de gestão.

## Limitações e itens ainda não concluídos

- Não houve conexão real com o Discord nem validação dos IDs dentro do servidor. Execute `/diagnostico` após configurar o `.env`.
- Não foi possível testar a execução na VPS, envio real de DMs, anexos ou permissões de canal em produção.
- A instalação completa de dependências não foi concluída no ambiente de análise; o ZIP não inclui `node_modules`.
- O projeto requer Node.js 24 ou superior. Em produção execute `npm ci` na VPS.
- A especificação master contém outros sistemas que não fazem parte desta etapa: `/embed`, punições, feedback manual/automático, sugestões funcionais, lembretes, boas-vindas configuráveis, status avançado, renomeação por webhook e painel administrativo unificado. Eles permanecem pendentes e não são declarados como concluídos.
