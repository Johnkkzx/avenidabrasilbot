import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const admin = read('../src/admin-ui.mjs');
const bot = read('../src/bot.mjs');
const commands = read('../src/commands.mjs');

const block = (source, start, end) => {
  const a = source.indexOf(start);
  assert.notEqual(a, -1, `Bloco não encontrado: ${start}`);
  const b = source.indexOf(end, a + start.length);
  assert.notEqual(b, -1, `Fim do bloco não encontrado: ${end}`);
  return source.slice(a, b);
};

test('/painel oferece criação, edição não destrutiva e listagem em uma única interface', () => {
  assert.match(admin, /panelui:create/);
  assert.match(admin, /panelui:edit/);
  assert.match(admin, /panelui:delete/);
  assert.match(admin, /panelui:confirmdelete/);
  assert.match(admin, /DELETE FROM panels WHERE id=\?/);
  assert.match(admin, /message\.delete\(\)/);
  assert.match(admin, /panelui:list/);
  assert.match(admin, /updatePanel\(existing, spec\)/);
  assert.match(admin, /ChannelSelectMenuBuilder/);
});

test('allowlist não publica painel agregado; cada candidatura gera um embed individual', () => {
  assert.doesNotMatch(admin, /allowlist-review/);
  assert.match(bot, /function applicationReviewPayload\(a\)/);
  assert.match(bot, /async function postApplicationReview\(id\)/);
  assert.match(bot, /review_message_id/);
  assert.match(bot, /PERGUNTA/);
  assert.match(bot, /RESPOSTA/);
});

test('aprovação inicial envia para entrevista e /aprovar é a etapa final', () => {
  assert.match(bot, /roles\.add\(cfg\.roles\.waitingInterview/);
  assert.match(bot, /status='awaiting_interview'/);
  assert.match(bot, /async function finalApprove/);
  assert.match(bot, /roles\.add\(cfg\.roles\.citizen/);
  assert.match(bot, /command==='aprovar'[\s\S]*?return finalApprove/);
});

test('seletores de canal/cargo do /menu são reconhecidos antes de qualquer outra operação assíncrona', () => {
  const route = block(bot, 'async function handle(i) {', '\n  if(i.isChatInputCommand()) {');
  assert.match(route, /menu:selectchannel/);
  assert.match(route, /menu:selectrole/);
  assert.ok(route.indexOf('await i.deferUpdate()') < route.indexOf('if(!i.inGuild())'));
  assert.ok(route.indexOf('await i.deferUpdate()') < route.indexOf('await guild.members.fetch'));
});

test('a sessão inicial usa colunas explícitas após as migrações SQLite', () => {
  assert.match(bot, /INSERT INTO sessions\(user_id,channel_id,created_at,step,answers,deadline,character_name,message_id,identity_verified\)/);
});

test('painéis antigos e seus registros são preservados automaticamente', () => {
  const cleanup = block(bot, 'async function cleanupLegacyPanels() {', '\nasync function configure(i) {');
  assert.match(cleanup, /preserved: true/);
  assert.doesNotMatch(cleanup, /message\.delete|DELETE FROM panels|db\.set/);
});

test('transcript não é publicado como fallback no canal do ticket quando DM falha', () => {
  const close = block(bot, 'async function closeTicket(i,id,reason) {', '\n// ---------------- Panels / configuration ----------------');
  assert.match(close, /dmTranscript\(/);
  assert.match(close, /await c\.delete\(/);
  assert.doesNotMatch(close, /c\.send\([^)]*transcript/i);
  assert.match(close, /não há fallback no ticket/i);
});

test('comando de consulta de transcript não é registrado', () => {
  assert.doesNotMatch(commands, /command\(['"]transcript['"]/);
});

test('transcript representa embeds e formulários em texto legível, sem despejar JSON', () => {
  const transcript = block(bot, 'function transcriptEmbedText(value,index) {', '\nasync function saveTranscript');
  assert.match(transcript, /Título:/);
  assert.match(transcript, /Descrição:/);
  assert.match(transcript, /for\(const field of data\.fields/);
  const save = block(bot, 'async function saveTranscript(c,t) {', '\nasync function dmTranscript');
  assert.match(save, /transcriptFieldLabel/);
  assert.match(save, /transcriptEmbedHtml/);
  assert.doesNotMatch(save, /JSON\.stringify\(embed\.toJSON/);
  assert.doesNotMatch(save, /JSON\.stringify\(form/);
});

test('os módulos auxiliares anunciam publicação manual e só atualizam registros existentes', () => {
  for (const file of ['staff-ponto.mjs','jobs.mjs','businesses.mjs','communities.mjs','organizations.mjs','city-logs.mjs','anti-spam.mjs']) {
    const source=read('../src/'+file);
    assert.match(source, /publica(?:do|ção)? pelo \/painel|controlada pelo \/painel|painel.*\/painel/i, `${file} precisa documentar que o /painel publica`);
  }
  assert.match(bot, /Nenhum painel público é criado automaticamente/);
});

test('/menu configura uma função por vez usando seletores nativos, sem digitar IDs', () => {
  assert.match(admin, /Canais → Bate-ponto → escolher canal/);
  assert.match(admin, /new ChannelSelectMenuBuilder\(\)/);
  assert.match(admin, /new RoleSelectMenuBuilder\(\)/);
  assert.match(admin, /Selecione o canal para/);
  assert.doesNotMatch(admin, /textInput\(['"]channel[_-]?id/i);
});

test('/painel lista canal, ID da mensagem, responsável, data e situação', () => {
  assert.match(admin, /Canal: <#\$\{panel\.channel_id\}>/);
  assert.match(admin, /Mensagem: \$\{messageId\}/);
  assert.match(admin, /Criado por: \$\{creator\}/);
  assert.match(admin, /created_at/);
  assert.match(admin, /Publicado|Registro pendente/);
});

test('logs administrativos são formatados com rótulos legíveis em vez de JSON bruto', () => {
  assert.match(bot, /function auditKeyLabel\(key\)/);
  assert.match(bot, /Responsável/);
  assert.match(bot, /ID do Discord/);
  assert.match(bot, /JSON\.parse\(value\)/);
  assert.match(bot, /auditKeyLabel\(key\)/);
});

test('a inicialização não executa migração destrutiva de painéis', () => {
  assert.doesNotMatch(bot, /legacyPanelCleanupV6|legacyPanelCleanupV5/);
  assert.match(bot, /nenhum painel existente será apagado automaticamente/);
});
