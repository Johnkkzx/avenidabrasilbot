> **Documento histórico:** este changelog registra alterações acumuladas em etapas anteriores. Para instruções e estado atual, consulte `../ENTREGA-FINAL.md` e `../../README.md`.

# Correções aplicadas — 01/12/2026

## Revisão anterior mantida
- Corrigido o script `npm start`: usa `index.js`, o ponto de entrada que compõe os módulos.
- Validação inicial de `DISCORD_TOKEN` e `GUILD_ID`.
- Sobrescritas de cargos do `.env` no núcleo e módulos auxiliares.
- Painel de propostas usa `channels.proposal` e o registro único do painel.
- Allowlist recupera slots de avaliação apagados e usa paginação conforme o número real de perguntas.
- Editor genérico não sobrescreve painéis gerenciados por módulos próprios.
- Ponte FiveM não impede o login do Discord se estiver indisponível.

## Correções desta etapa
- Hierarquia deixou de ser um painel placeholder e passa a ler Direção, Administração, Coordenação, Supervisão, Moderação e Suporte dos cargos reais configurados no Discord.
- Hierarquia atualiza quando há entrada/saída de membro ou alteração de cargos.
- Cargos sem ID ou inexistentes são sinalizados; IDs não foram presumidos.
- Handlers de FAC/ORG/Empresas passaram a avaliar os cargos diretamente pelo payload da interação ou pelo cache do GuildMember, removendo a busca REST redundante prévia. O roteador principal agora entrega os namespaces desses módulos sem tentar responder ao mesmo componente em paralelo. Trabalhos e Central de Logs também usam as roles do payload e reservam revalidação REST apenas para consultas demoradas.
- `npm run direto` agora usa `index.js`, carregando todos os módulos do bot.
- `STAFF_ROLE_IDS` permite configurar cargos adicionais autorizados a bater ponto.
- Preparação de áreas privadas não concede Suporte ao canal de logs quando `logs` e `ticketHistory` compartilham o mesmo ID.
- Scripts de manutenção/publicação não são mais executados por import durante o boot; há scripts npm explícitos para executá-los.
- Segredo removido de `game-bridge.json`; a ponte requer `GAME_BRIDGE_KEY` no ambiente.
- Adicionados testes de extração de cargos e autorização por cargo.

## Testes desta etapa
- Sintaxe: 25 arquivos aprovados.
- Testes: 14/14 aprovados.

## Pendências
A lista completa está em `historico/AUDITORIA-ETAPA-1.md`. A integração QBOX real, transcript na nuvem, novas funcionalidades administrativas e o teste de produção dependem dos arquivos/configurações externos do servidor e dos IDs que faltam.

## Etapa 2 — configuração de tickets, hierarquia, alinhamento e transcripts (01/12/2026)

- Aplicados os IDs fornecidos para os sete cargos da hierarquia, cargo de ponto, Financeiro, canais de painel/log e seis categorias de ticket.
- Painel público permite escolher Suporte, Financeiro, Recorrer Banimento, Denúncias, Denúncias Staff ou Parcerias.
- As permissões de visualização e de assumir/encerrar ticket seguem a categoria escolhida.
- Log geral limitado a Diretor e Administrador; tickets de Financeiro, Denúncias Staff e Parcerias não são copiados para o histórico amplo da staff de ponto.
- Hierarquia sincroniza os sete cargos configurados.
- Alinhamento passou a ser totalmente manual em relação à whitelist; os comandos registram e notificam, sem integração de escrita com QBOX.
- Transcripts HTML/TXT ficam na VPS, entram nos backups locais e são entregues ao cidadão como anexo privado; TXT é fallback se o HTML ultrapassar o limite de anexo.
- Adicionados testes de IDs, permissões e segregação de históricos sensíveis.


## Etapa 3 — sistemas administrativos adicionais (01/12/2026)

- Implementados comandos de embeds, registros administrativos de punição (sem ação no FiveM), feedback, lembretes persistentes, sugestões/votação, pesquisa de transcript, relatórios de ponto/tickets, DM e say.
- Adicionado painel do proprietário para cargos, canais, categorias e parâmetros do servidor; alterações persistidas no SQLite. Mudanças de cargos/categorias e canais privados reaplicam permissões; alguns módulos auxiliares precisam de restart para atualizar destinos em memória.
- Adicionados boas-vindas configuráveis, status do bot/FiveM e webhook de rename opcional com autenticação.
- Corrigida autorização de comandos para ler tanto cargos no cache `GuildMember` quanto lista de IDs no payload de interação do Discord.
- Corrigida consulta de transcripts para respeitar as mesmas regras de acesso quando o Discord fornece o membro em formato bruto.
- Bateria final: `npm test` 32/32; `npm run check` 35 arquivos validados. Execução real ainda depende de Node 24, `npm ci` na VPS e credenciais do Discord.

- Separação de privilégios: Diretor, Coordenador, Supervisor e Administrador têm poderes administrativos comuns; Moderador mantém funções de staff/moderação, sem receber automaticamente os poderes de gestão geral.
