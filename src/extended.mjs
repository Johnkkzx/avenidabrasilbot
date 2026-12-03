// Extended administrative features for Avenida Brasil RP.
// All durable state is stored in the existing SQLite database.
import fs from 'node:fs';
import path from 'node:path';
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
  MessageFlags, ModalBuilder, PermissionFlagsBits as P, StringSelectMenuBuilder,
  TextInputBuilder, TextInputStyle, ChannelType
} from 'discord.js';
import { ticketStaffRoleIds, supervisorAndAboveRoleIds } from './ticket-policy.mjs';
import { memberRoleIds, memberHasAnyRole, isSendableTextChannel } from './core.mjs';
import { parseReminderDate } from './reminder-time.mjs';
import { parseHttpUrl, safeHttpUrl } from './url-utils.mjs';

const row = (...components) => new ActionRowBuilder().addComponents(...components);
const button = (customId, label, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
const idPattern = /^\d{17,20}$/;
const htmlEscape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]));
const clean = (value, max = 1800) => String(value ?? '').replace(/@everyone|@here/g, '@\u200b$&').slice(0, max);

function managerRoleIds(roles = {}) {
  // Coordenação, Supervisão, Administração e Moderação recebem as mesmas
  // funções administrativas comuns. A política de tickets sensíveis é separada.
  return [roles.director, roles.coordinator, roles.supervisor, roles.admin].filter(Boolean);
}
function memberUserId(member) { return member?.id ?? member?.user?.id ?? null; }
function hasPermission(member, permission) {
  if (typeof member?.permissions?.has === 'function') return member.permissions.has(permission);
  try { return (BigInt(member?.permissions ?? 0) & permission) === permission; }
  catch { return false; }
}
function canManage(member, guild, roles) {
  const userId = memberUserId(member);
  return Boolean(member && (userId === guild?.ownerId || hasPermission(member, P.Administrator) ||
    hasPermission(member, P.ManageGuild) || memberHasAnyRole(member, managerRoleIds(roles))));
}
function canUsePunishments(member, guild, roles) {
  const userId = memberUserId(member);
  return Boolean(member && (userId === guild?.ownerId || hasPermission(member, P.Administrator) ||
    memberHasAnyRole(member, [roles.staffPoint])));
}
function canUseStaff(member, guild, roles) {
  const userId = memberUserId(member);
  const ids = [roles.staffPoint, roles.director, roles.coordinator, roles.supervisor, roles.admin,
    roles.moderator, roles.support, roles.apprentice, ...(roles.staff ?? [])].filter(Boolean);
  return Boolean(member && (userId === guild?.ownerId || memberHasAnyRole(member, ids)));
}
function formatDuration(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(minutes / 60)}h ${minutes % 60}min`;
}

export function installExtendedFeatures({ client, db, getGuild, getConfig, saveConfig, audit, moderationAudit, onConfigChanged }) {
  db.db.exec(`
    CREATE TABLE IF NOT EXISTS punishments(
      id INTEGER PRIMARY KEY AUTOINCREMENT,type TEXT NOT NULL,user_id TEXT NOT NULL,game_id TEXT NOT NULL,
      reason TEXT NOT NULL,duration TEXT,details TEXT,created_by TEXT NOT NULL,created_at INTEGER NOT NULL,
      channel_id TEXT NOT NULL,message_id TEXT
    );
    CREATE INDEX IF NOT EXISTS punishments_user_created ON punishments(user_id,created_at);
    CREATE TABLE IF NOT EXISTS staff_feedback(
      id INTEGER PRIMARY KEY AUTOINCREMENT,staff_id TEXT NOT NULL,reviewer_id TEXT NOT NULL,
      ticket_id INTEGER,rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),comment TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_ticket_feedback ON staff_feedback(ticket_id) WHERE ticket_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS staff_feedback_staff ON staff_feedback(staff_id,created_at);
    CREATE TABLE IF NOT EXISTS reminders(
      id INTEGER PRIMARY KEY AUTOINCREMENT,creator_id TEXT NOT NULL,target_user_id TEXT,channel_id TEXT,
      message TEXT NOT NULL,due_at INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,delivered_at INTEGER,last_error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,next_attempt_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS reminders_due ON reminders(status,due_at);
    CREATE TABLE IF NOT EXISTS suggestions(
      id INTEGER PRIMARY KEY AUTOINCREMENT,submitter_id TEXT NOT NULL,content TEXT NOT NULL,
      channel_id TEXT NOT NULL,message_id TEXT,thread_id TEXT,status TEXT NOT NULL DEFAULT 'open',
      decided_by TEXT,decision_note TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS suggestion_votes(
      suggestion_id INTEGER NOT NULL,user_id TEXT NOT NULL,vote INTEGER NOT NULL CHECK(vote IN (-1,1)),
      created_at INTEGER NOT NULL,PRIMARY KEY(suggestion_id,user_id),
      FOREIGN KEY(suggestion_id) REFERENCES suggestions(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS ticket_notes(
      id INTEGER PRIMARY KEY AUTOINCREMENT,ticket_id INTEGER NOT NULL,author_id TEXT NOT NULL,
      note TEXT NOT NULL,created_at INTEGER NOT NULL
    );
  `);

  // Upgrade databases created by earlier bot versions without destroying reminder history.
  const reminderColumns = new Set(db.all('PRAGMA table_info(reminders)').map(column => column.name));
  if (!reminderColumns.has('attempts')) db.db.exec('ALTER TABLE reminders ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0');
  if (!reminderColumns.has('next_attempt_at')) db.db.exec('ALTER TABLE reminders ADD COLUMN next_attempt_at INTEGER');

  let reminderTimer;
  let statusTimer;
  const getRoles = () => getConfig().roles ?? {};
  const getChannels = () => getConfig().channels ?? {};
  const roleAllowedForTicket = (member, kind) => {
    const roles = getRoles();
    return memberUserId(member) === getGuild()?.ownerId || memberHasAnyRole(member, ticketStaffRoleIds(kind, roles));
  };
  async function respond(i, content, extra = {}) {
    const payload = { content, allowedMentions: { parse: [] }, ...extra };
    if (i.deferred || i.replied) return i.editReply(payload);
    return i.reply({ ...payload, flags: MessageFlags.Ephemeral });
  }
  async function getTextChannel(id) {
    if (!id) throw Error('O canal necessário não está configurado.');
    const guild = getGuild();
    const target = await guild.channels.fetch(id);
    if (!isSendableTextChannel(target)) throw Error(`Canal de texto indisponível: ${id}`);
    return target;
  }
  async function safeDm(userId, payload) {
    try {
      const user = await client.users.fetch(userId);
      await user.send({ ...payload, allowedMentions: { parse: [] } });
      return true;
    } catch (error) {
      if (![50007, 10013].includes(error.code)) console.error('[Extended] Falha em DM:', error.code ?? error.name);
      return false;
    }
  }
  async function saveAttachment(attachment, prefix) {
    if (!attachment) return null;
    if (attachment.size > 5 * 1024 * 1024) throw Error('O arquivo deve ter até 5 MB.');
    const ext = path.extname(attachment.name ?? '').toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext)) throw Error('Use PNG, JPG, GIF ou WEBP.');
    const attachmentUrl = parseHttpUrl(attachment.url, { httpsOnly: true, label: 'Link do anexo' });
    if (!attachmentUrl) throw Error('Não foi possível identificar o link do anexo enviado.');
    const url = new URL(attachmentUrl);
    if (!['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname)) throw Error('O anexo precisa vir do Discord.');
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error('Não foi possível baixar o anexo.');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 5 * 1024 * 1024) throw Error('O anexo excedeu 5 MB.');
    fs.mkdirSync('data/assets', { recursive: true });
    const file = `data/assets/${prefix}-${Date.now()}${ext}`;
    fs.writeFileSync(file, bytes);
    return file;
  }
  function imageUrl(value, label) {
    if (!value) return null;
    return parseHttpUrl(value, { httpsOnly: true, label });
  }
  async function logPunishment(type, user, gameId, reason, duration, details, channelId, responsible) {
    const target = await getTextChannel(channelId);
    const id = Number(db.run(`INSERT INTO punishments(type,user_id,game_id,reason,duration,details,created_by,created_at,channel_id)
      VALUES(?,?,?,?,?,?,?,?,?)`, type, user.id, gameId, reason, duration ?? null, details ?? null,
      responsible.id, Date.now(), target.id).lastInsertRowid);
    const titles = { adv: '⚠️ ADVERTÊNCIA REGISTRADA', ban: '⛔ BANIMENTO REGISTRADO', resultss: '📋 RESULTADO ADMINISTRATIVO' };
    const embed = new EmbedBuilder().setColor(type === 'ban' ? '#b42318' : '#e31b23')
      .setTitle(`${titles[type]} • #${id}`)
      .addFields(
        { name: 'Membro', value: `<@${user.id}> (${user.id})`, inline: true },
        { name: 'ID no FiveM', value: String(gameId), inline: true },
        { name: 'Responsável', value: `<@${responsible.id}>`, inline: true },
        { name: type === 'resultss' ? 'Situação' : 'Motivo', value: clean(reason, 1000) }
      )
      .setTimestamp(new Date());
    if (duration) embed.addFields({ name: 'Tempo / duração', value: clean(duration, 100) });
    embed.setFooter({ text: 'Registro administrativo do Discord • Não executa punição no FiveM' });
    const message = await target.send({ embeds: [embed], allowedMentions: { parse: [] } });
    db.run('UPDATE punishments SET message_id=? WHERE id=?', message.id, id);
    await moderationAudit(`Registro ${type}`, { registro: id, membro: user.id, idFiveM: gameId, responsavel: responsible.id, motivo: reason, tempo: duration ?? null, canal: target.id });
    return id;
  }
  function ticketFeedbackPayload(ticketId) {
    return { content: `Obrigado por avaliar o ticket #${ticketId}. Caso queira, deixe um comentário opcional:`,
      components: [row(button(`rating-comment:${ticketId}`, 'Adicionar comentário', ButtonStyle.Secondary))] };
  }
  async function recordTicketRating(ticketId, reviewerId, rating) {
    const ticket = db.get('SELECT * FROM tickets WHERE id=?', ticketId);
    const staffId=ticket?.claimed_by??ticket?.closed_by;
    if (!ticket || !staffId || ![1, 2, 3, 4, 5].includes(rating)) return false;
    db.run(`INSERT OR IGNORE INTO staff_feedback(staff_id,reviewer_id,ticket_id,rating,comment,created_at)
      VALUES(?,?,?,?,?,?)`, staffId, reviewerId, ticketId, rating, '', Date.now());
    await audit('Feedback automático de ticket', { ticket: ticketId, atendente: staffId, avaliador: reviewerId, nota: rating });
    return true;
  }
  async function createSuggestion(userId, content) {
    const channelId = getChannels().suggestions;
    const target = await getTextChannel(channelId);
    const now = Date.now();
    const id = Number(db.run(`INSERT INTO suggestions(submitter_id,content,channel_id,created_at,updated_at)
      VALUES(?,?,?,?,?)`, userId, clean(content, 1800), target.id, now, now).lastInsertRowid);
    const payload = await suggestionPayload(id);
    const message = await target.send(payload);
    db.run('UPDATE suggestions SET message_id=? WHERE id=?', message.id, id);
    try {
      const thread = await message.startThread({ name: `Discussão da sugestão #${id}`.slice(0, 100), autoArchiveDuration: 10080 });
      db.run('UPDATE suggestions SET thread_id=? WHERE id=?', thread.id, id);
      await thread.send(`Discussão vinculada à sugestão #${id}. Mantenha o respeito e não publique dados privados.`);
    } catch (error) {
      // Thread creation can fail due to channel permissions; voting still works.
      console.warn('[Sugestões] Não foi possível criar tópico:', error.code ?? error.name);
    }
    await audit('Sugestão criada', { sugestao: id, autor: userId, canal: target.id });
    return id;
  }
  async function suggestionPayload(id) {
    const item = db.get('SELECT * FROM suggestions WHERE id=?', id);
    if (!item) throw Error('Sugestão não encontrada.');
    const up = db.get('SELECT COUNT(*) AS n FROM suggestion_votes WHERE suggestion_id=? AND vote=1', id).n;
    const down = db.get('SELECT COUNT(*) AS n FROM suggestion_votes WHERE suggestion_id=? AND vote=-1', id).n;
    const status = item.status === 'open' ? '🟡 Em votação' : item.status === 'approved' ? '✅ Aprovada' : '❌ Reprovada';
    const embed = new EmbedBuilder().setColor(item.status === 'approved' ? '#16803c' : item.status === 'rejected' ? '#b42318' : '#e31b23')
      .setTitle(`💡 Sugestão #${id}`)
      .setDescription(clean(item.content, 1800))
      .addFields(
        { name: 'Autor', value: `<@${item.submitter_id}>`, inline: true },
        { name: 'Status', value: status, inline: true },
        { name: 'Votos', value: `👍 ${up} • 👎 ${down}`, inline: true }
      ).setTimestamp(new Date(item.created_at));
    if (item.decided_by) embed.addFields({ name: 'Decisão', value: `Responsável: <@${item.decided_by}>\n${clean(item.decision_note || 'Sem observação.', 800)}` });
    const components = item.status === 'open' ? [row(button(`suggestion:vote:${id}:1`, '👍 Apoiar', ButtonStyle.Success), button(`suggestion:vote:${id}:-1`, '👎 Não apoiar', ButtonStyle.Danger))] : [];
    if (canManage(getGuild()?.members?.me, getGuild(), getRoles()) && item.status === 'open') {
      components.push(row(button(`suggestion:decision:${id}:approved`, 'Aprovar', ButtonStyle.Success), button(`suggestion:decision:${id}:rejected`, 'Reprovar', ButtonStyle.Danger)));
    } else if (item.status === 'open') {
      // Decision buttons are shown to the staff too; runtime permission is validated on click.
      components.push(row(button(`suggestion:decision:${id}:approved`, 'Aprovar', ButtonStyle.Success), button(`suggestion:decision:${id}:rejected`, 'Reprovar', ButtonStyle.Danger)));
    }
    return { embeds: [embed], components, allowedMentions: { parse: [] } };
  }
  async function refreshSuggestion(id) {
    const item = db.get('SELECT * FROM suggestions WHERE id=?', id);
    if (!item?.message_id) return;
    const channel = await getTextChannel(item.channel_id);
    const message = await channel.messages.fetch(item.message_id);
    await message.edit(await suggestionPayload(id));
  }
  async function submitSuggestionModal(i) {
    if (!i.deferred && !i.replied) await i.deferReply({ flags: MessageFlags.Ephemeral });
    const id = await createSuggestion(i.user.id, i.fields.getTextInputValue('content'));
    return respond(i, `✅ Sugestão #${id} publicada. A comunidade já pode votar e discutir no tópico.`);
  }
  async function handleSuggestionButton(i) {
    const parts = i.customId.split(':');
    const action = parts[1];
    const id = Number(parts[2]);
    const item = db.get('SELECT * FROM suggestions WHERE id=?', id);
    if (!item) return respond(i, 'Sugestão não encontrada.');
    if (action === 'vote') {
      if (item.status !== 'open') return respond(i, 'Esta sugestão já foi encerrada.');
      if (!i.deferred && !i.replied) await i.deferReply({ flags: MessageFlags.Ephemeral });
      const value = Number(parts[3]);
      if (![1, -1].includes(value)) return respond(i, 'Voto inválido.');
      const previous = db.get('SELECT vote FROM suggestion_votes WHERE suggestion_id=? AND user_id=?', id, i.user.id);
      if (previous?.vote === value) db.run('DELETE FROM suggestion_votes WHERE suggestion_id=? AND user_id=?', id, i.user.id);
      else db.run(`INSERT INTO suggestion_votes(suggestion_id,user_id,vote,created_at) VALUES(?,?,?,?)
        ON CONFLICT(suggestion_id,user_id) DO UPDATE SET vote=excluded.vote,created_at=excluded.created_at`, id, i.user.id, value, Date.now());
      await refreshSuggestion(id);
      return respond(i, previous?.vote === value ? 'Seu voto foi removido.' : 'Seu voto foi registrado.');
    }
    if (action === 'decision') {
      if (!canManage(i.member, getGuild(), getRoles())) return respond(i, 'Somente a gestão pode aprovar ou reprovar sugestões.');
      if (item.status !== 'open') return respond(i, 'Esta sugestão já foi decidida.');
      const status = parts[3];
      if (!['approved', 'rejected'].includes(status)) return respond(i, 'Decisão inválida.');
      const modal = new ModalBuilder().setCustomId(`suggestion:decide:${id}:${status}`).setTitle(status === 'approved' ? 'Aprovar sugestão' : 'Reprovar sugestão')
        .addComponents(row(new TextInputBuilder().setCustomId('note').setLabel('Observação (opcional)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(800)));
      return i.showModal(modal);
    }
    return false;
  }
  async function welcomeMember(member) {
    const conf = db.setting('welcomeConfig', null);
    const channelId = getChannels().welcome || conf?.channelId || '';
    if (!conf?.enabled || !channelId) return false;
    const channel = await getTextChannel(channelId);
    const username = member.user.globalName ?? member.user.username;
    const tokens = { '{user}': `<@${member.id}>`, '{username}': username, '{count}': String(member.guild.memberCount), '{server}': member.guild.name };
    let description = conf.message ?? 'Bem-vindo(a) ao **{server}**, {user}! Leia as regras e inicie sua jornada.';
    for (const [key, value] of Object.entries(tokens)) description = description.replaceAll(key, value);
    const embed = new EmbedBuilder().setColor(conf.color ?? '#e31b23')
      .setTitle(conf.title ?? `Bem-vindo(a) ao ${member.guild.name}`)
      .setDescription(clean(description, 3500)).setTimestamp(new Date());
    const files = [];
    if (conf.imagePath && fs.existsSync(conf.imagePath)) { const name = path.basename(conf.imagePath); files.push(new AttachmentBuilder(conf.imagePath, { name })); embed.setImage(`attachment://${name}`); }
    else { const image = safeHttpUrl(conf.image, true); if (image) embed.setImage(image); }
    if (conf.thumbPath && fs.existsSync(conf.thumbPath)) { const name = path.basename(conf.thumbPath); files.push(new AttachmentBuilder(conf.thumbPath, { name })); embed.setThumbnail(`attachment://${name}`); }
    else { const thumbnail = safeHttpUrl(conf.thumbnail, true); if (thumbnail) embed.setThumbnail(thumbnail); }
    await channel.send({ embeds: [embed], files, allowedMentions: { users: [member.id] } });
    return true;
  }
  async function createReminder(i) {
    const message = clean(i.options.getString('mensagem'), 1500).trim();
    const rawDate = i.options.getString('data-hora');
    const due = parseReminderDate(rawDate);
    const target = i.options.getUser('usuario');
    const channelOption = i.options.getChannel('canal');
    if (!Number.isFinite(due) || due <= Date.now()) return respond(i, 'Data/hora inválida ou no passado. Use YYYY-MM-DD HH:mm (horário de Brasília) ou ISO com fuso.');
    if (!target && !channelOption) return respond(i, 'Informe um usuário, um canal ou ambos para receber o lembrete.');
    const id = Number(db.run(`INSERT INTO reminders(creator_id,target_user_id,channel_id,message,due_at,created_at)
      VALUES(?,?,?,?,?,?)`, i.user.id, target?.id ?? null, channelOption?.id ?? null, message, due, Date.now()).lastInsertRowid);
    await audit('Lembrete criado', { lembrete: id, autor: i.user.id, usuario: target?.id ?? null, canal: channelOption?.id ?? null, data: new Date(due).toISOString() });
    return respond(i, `✅ Lembrete #${id} agendado para <t:${Math.floor(due / 1000)}:F>. Ele continuará salvo mesmo após reiniciar o bot.`);
  }
  async function deliverDueReminders() {
    const now = Date.now();
    const due = db.all("SELECT * FROM reminders WHERE status='pending' AND due_at<=? AND (next_attempt_at IS NULL OR next_attempt_at<=?) ORDER BY due_at LIMIT 50", now, now);
    for (const item of due) {
      const updated = db.run("UPDATE reminders SET status='sending',attempts=attempts+1 WHERE id=? AND status='pending'", item.id);
      if (!updated.changes) continue;
      let delivered = false;
      const failures = [];
      if (item.target_user_id) {
        const ok = await safeDm(item.target_user_id, { content: `⏰ **Lembrete #${item.id} • Avenida Brasil**\n${item.message}` });
        delivered ||= ok; if (!ok) failures.push('DM não entregue');
      }
      if (item.channel_id) {
        try {
          const channel = await getTextChannel(item.channel_id);
          await channel.send({ content: `${item.target_user_id ? `<@${item.target_user_id}> ` : ''}⏰ **Lembrete #${item.id}**\n${item.message}`, allowedMentions: { users: item.target_user_id ? [item.target_user_id] : [] } });
          delivered = true;
        } catch (error) { failures.push(`Canal: ${error.code ?? error.message}`); }
      }
      const attempts = Number(item.attempts ?? 0) + 1;
      const finalStatus = delivered ? 'sent' : attempts >= 5 ? 'failed' : 'pending';
      const retryAt = finalStatus === 'pending' ? Date.now() + Math.min(60 * 60 * 1000, 30_000 * (2 ** (attempts - 1))) : null;
      db.run('UPDATE reminders SET status=?,delivered_at=?,last_error=?,next_attempt_at=? WHERE id=?',
        finalStatus, delivered ? Date.now() : null, failures.join('; ').slice(0, 500), retryAt, item.id);
      await audit('Lembrete processado', { lembrete: item.id, tentativa: attempts, entregue: delivered, status: finalStatus, proximaTentativa: retryAt, falhas: failures });
    }
  }
  async function statusBotEmbed(spec = {}) {
    const guild = getGuild();
    const openTickets = db.get("SELECT COUNT(*) AS n FROM tickets WHERE status='open'").n;
    const presenceEnabled = process.env.ENABLE_PRESENCE_INTENT === 'true';
    const online = presenceEnabled ? (guild?.presences?.cache?.filter(p => ['online', 'idle', 'dnd'].includes(p.status)).size ?? 0) : null;
    const staffRoles = [getRoles().director, getRoles().coordinator, getRoles().supervisor, getRoles().admin,
      getRoles().moderator, getRoles().support, getRoles().apprentice, getRoles().staffPoint].filter(Boolean);
    let onlineStaff = null;
    if (presenceEnabled && guild) {
      const members = await guild.members.fetch();
      onlineStaff = [...members.values()].filter(m => staffRoles.some(roleId => m.roles.cache.has(roleId)) &&
        ['online', 'idle', 'dnd'].includes(m.presence?.status)).length;
    }
    return new EmbedBuilder().setColor(spec.color || '#e31b23').setTitle(spec.title || '📡 Status do Bot • Avenida Brasil')
      .setDescription(spec.text || 'Acompanhe a conexão e a atividade dos principais sistemas do Discord.')
      .addFields(
        { name: 'Conexão Discord', value: client.isReady() ? '🟢 Conectado' : '🔴 Desconectado', inline: true },
        { name: 'Latência', value: Number.isFinite(client.ws.ping) ? `${Math.round(client.ws.ping)} ms` : 'Indisponível', inline: true },
        { name: 'Membros', value: String(guild?.memberCount ?? '—'), inline: true },
        { name: 'Tickets abertos', value: String(openTickets), inline: true },
        { name: 'Staff online', value: onlineStaff === null ? 'Indisponível (intenção de presença não habilitada)' : String(onlineStaff), inline: true },
        { name: 'Membros online', value: online === null ? 'Indisponível (intenção de presença não habilitada)' : String(online), inline: true }
      ).setFooter({ text: spec.footer || `Avenida Brasil • Atualizado às ${new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` });
  }
  client.avenidaPanelRenderers ??= new Map();
  client.avenidaPanelRenderers.set('status-bot', async spec => ({ embeds: [await statusBotEmbed(spec)], components: [], allowedMentions: { parse: [] } }));

  async function refreshBotStatus() {
    const guild = getGuild();
    if (!guild || !client.isReady()) return false;
    // Atualiza somente painéis que já foram publicados pelo /painel. Nunca cria mensagem.
    const panels = db.all("SELECT * FROM panels WHERE kind='status-bot' ORDER BY id");
    for (const panel of panels) {
      const channel = await guild.channels.fetch(panel.channel_id).catch(() => null);
      if (!channel?.messages) continue;
      const message = await channel.messages.fetch(panel.message_id).catch(error => error.code === 10008 ? null : Promise.reject(error));
      if (message) await message.edit({ embeds: [await statusBotEmbed(JSON.parse(panel.spec || '{}'))], components: [] });
    }
    return panels.length > 0;
  }
  async function staffFeedback(i) {
    const staff = i.options.getUser('staff');
    const rating = i.options.getInteger('nota');
    const comment = clean(i.options.getString('comentario') ?? '', 1000).trim();
    if (staff.bot || staff.id === i.user.id) return respond(i, 'Selecione outro membro humano da staff para avaliar.');
    const member = await getGuild().members.fetch(staff.id).catch(() => null);
    if (!member || !canUseStaff(member, getGuild(), getRoles())) return respond(i, 'O usuário selecionado não possui cargo de staff configurado.');
    db.run('INSERT INTO staff_feedback(staff_id,reviewer_id,rating,comment,created_at) VALUES(?,?,?,?,?)', staff.id, i.user.id, rating, comment, Date.now());
    const stats = db.get('SELECT COUNT(*) AS n, AVG(rating) AS average FROM staff_feedback WHERE staff_id=?', staff.id);
    await audit('Feedback de staff registrado', { avaliado: staff.id, avaliador: i.user.id, nota: rating, media: Number(stats.average.toFixed(2)), quantidade: stats.n });
    return respond(i, `✅ Avaliação registrada para <@${staff.id}>. Média: **${stats.average.toFixed(2)}/5** em ${stats.n} avaliação(ões).`);
  }
  async function staffReport(i) {
    if (!canManage(i.member, getGuild(), getRoles())) return respond(i, 'Somente a gestão pode consultar relatórios gerais de ponto.');
    const period = i.options.getString('periodo');
    const user = i.options.getUser('usuario');
    const now = new Date();
    let start = 0;
    if (period === 'hoje') { const d = new Date(now); d.setHours(0, 0, 0, 0); start = d.getTime(); }
    else if (period === 'semana') { const d = new Date(now); d.setDate(d.getDate() - 7); start = d.getTime(); }
    else if (period === 'mes') { const d = new Date(now); d.setDate(1); d.setHours(0, 0, 0, 0); start = d.getTime(); }
    const rows = db.all(`SELECT user_id,display_name,SUM(COALESCE(duration_ms,CASE WHEN ended_at IS NULL THEN ?-started_at ELSE 0 END)) AS total,
      COUNT(*) AS shifts FROM staff_points WHERE started_at>=? ${user ? 'AND user_id=?' : ''} GROUP BY user_id ORDER BY total DESC LIMIT 20`, Date.now(), start, ...(user ? [user.id] : []));
    if (!rows.length) return respond(i, 'Nenhum registro de ponto encontrado nesse período.');
    const lines = rows.map((r, index) => `${index + 1}. **${clean(r.display_name, 70)}** (<@${r.user_id}>) — ${formatDuration(r.total)} • ${r.shifts} turno(s)`);
    const title = ({ hoje: 'Hoje', semana: 'Últimos 7 dias', mes: 'Mês atual', tudo: 'Todo o histórico' })[period];
    return respond(i, `**Relatório de ponto • ${title}**\n${lines.join('\n')}`.slice(0, 1900));
  }
  async function feedbackReport(i) {
    const staff = i.options.getUser('staff');
    const isSelf = staff.id === i.user.id;
    if (!isSelf && !canManage(i.member, getGuild(), getRoles())) return respond(i, 'Você só pode consultar suas próprias avaliações; a gestão pode consultar toda a equipe.');
    const target = await getGuild().members.fetch(staff.id).catch(() => null);
    if (!target || !canUseStaff(target, getGuild(), getRoles())) return respond(i, 'Esse usuário não é membro da staff configurada.');
    const stats = db.get('SELECT COUNT(*) AS count, AVG(rating) AS average FROM staff_feedback WHERE staff_id=?', staff.id);
    const history = db.all('SELECT reviewer_id,rating,comment,created_at,ticket_id FROM staff_feedback WHERE staff_id=? ORDER BY created_at DESC LIMIT 10', staff.id);
    if (!stats.count) return respond(i, `<@${staff.id}> ainda não recebeu avaliações.`);
    const lines = history.map(row => `• **${row.rating}/5** • <t:${Math.floor(row.created_at / 1000)}:d> • ${row.ticket_id ? `Ticket #${row.ticket_id}` : 'Feedback manual'}${row.comment ? `\n  ${clean(row.comment, 180)}` : ''}`);
    return respond(i, `**Avaliações de <@${staff.id}>**\nMédia: **${stats.average.toFixed(2)}/5** • ${stats.count} avaliação(ões)\n\n${lines.join('\n')}`.slice(0, 1900));
  }
  async function ticketReport(i) {
    if (!canManage(i.member, getGuild(), getRoles())) return respond(i, 'Somente a gestão pode consultar relatórios gerais de tickets.');
    const period=i.options.getString('periodo');
    const now=new Date();let start=0;
    if(period==='hoje'){const d=new Date(now);d.setHours(0,0,0,0);start=d.getTime();}
    else if(period==='semana'){const d=new Date(now);d.setDate(d.getDate()-7);start=d.getTime();}
    else if(period==='mes'){const d=new Date(now);d.setDate(1);d.setHours(0,0,0,0);start=d.getTime();}
    const totals=db.get(`SELECT COUNT(*) AS total,AVG(closed_at-created_at) AS average_ms FROM tickets WHERE status='closed' AND closed_at>=?`,start);
    const ranking=db.all(`SELECT COALESCE(claimed_by,closed_by) AS staff_id,COUNT(*) AS total,AVG(closed_at-created_at) AS average_ms
      FROM tickets WHERE status='closed' AND closed_at>=? GROUP BY COALESCE(claimed_by,closed_by) ORDER BY total DESC LIMIT 10`,start);
    const ratings=db.get(`SELECT COUNT(*) AS total,AVG(rating) AS average FROM tickets WHERE status='closed' AND closed_at>=? AND rating IS NOT NULL`,start);
    const title=({hoje:'Hoje',semana:'Últimos 7 dias',mes:'Mês atual',tudo:'Todo o histórico'})[period];
    const lines=ranking.length?ranking.map((r,index)=>`${index+1}. <@${r.staff_id}> — ${r.total} ticket(s) • média ${formatDuration(r.average_ms??0)}`).join('\n'):'Nenhum atendimento encerrado.';
    const avg=totals.average_ms===null?'—':formatDuration(totals.average_ms);
    return respond(i,`**Relatório de tickets • ${title}**\nEncerrados: **${totals.total}**\nTempo médio: **${avg}**\nAvaliações: **${ratings.total}** • média **${ratings.average?ratings.average.toFixed(2)+'/5':'—'}**\n\n**Ranking de atendimentos**\n${lines}`.slice(0,1900));
  }
  async function handle(i) {
    if (i.isChatInputCommand()) {
      const ownedCommands=['embed','adv','ban','resultss','feedback','dm','say','lembrete','lembretes','cancelar-lembrete','sugestao','ver-feedback','relatorio-ponto','relatorio-tickets'];
      if (!ownedCommands.includes(i.commandName)) return false;
      if (!i.deferred && !i.replied) await i.deferReply({ flags: MessageFlags.Ephemeral });
      switch (i.commandName) {
        case 'embed': {
          if (!canManage(i.member, getGuild(), getRoles())) return respond(i, 'Somente a gestão ou membros com Administrador/Gerenciar servidor podem usar /embed.');
          const channel = i.options.getChannel('canal') ?? i.channel;
          if (!isSendableTextChannel(channel)) return respond(i, 'Escolha um canal de texto válido.');
          const color = i.options.getString('cor') ?? getConfig().color ?? '#e31b23';
          if (!/^#[0-9a-f]{6}$/i.test(color)) return respond(i, 'Cor inválida. Use #e31b23.');
          const embed = new EmbedBuilder().setColor(color).setTitle(i.options.getString('titulo'))
            .setDescription(clean(i.options.getString('descricao'), 4000)).setTimestamp(new Date());
          const author = i.options.getString('autor'); if (author) embed.setAuthor({ name: author });
          const footer = i.options.getString('rodape'); if (footer) embed.setFooter({ text: footer });
          const image = imageUrl(i.options.getString('imagem'), 'Imagem'); if (image) embed.setImage(image);
          const thumb = imageUrl(i.options.getString('miniatura'), 'Miniatura'); if (thumb) embed.setThumbnail(thumb);
          const sent = await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
          await audit('Embed personalizado publicado', { autor: i.user.id, canal: channel.id, mensagem: sent.id });
          return respond(i, `✅ Embed enviado em <#${channel.id}>.`);
        }
        case 'adv': case 'ban': case 'resultss': {
          if (!canUsePunishments(i.member, getGuild(), getRoles())) return respond(i, 'Este comando exige o cargo Todos podem bater ponto ou Administrador do servidor.');
          const user = i.options.getUser('usuario');
          if (user.bot) return respond(i, 'Não é possível registrar este tipo de ação para um bot.');
          const gameId = i.options.getString('id-fivem').trim();
          const reason = i.commandName === 'resultss' ? i.options.getString('situacao').trim() : i.options.getString('motivo').trim();
          const duration = i.commandName === 'adv' ? i.options.getString('tempo').trim() : null;
          const channelKey = { adv: 'warnings', ban: 'bans', resultss: 'punishmentResults' }[i.commandName];
          const id = await logPunishment(i.commandName, user, gameId, reason, duration, null, getChannels()[channelKey], i.user);
          return respond(i, `✅ Registro administrativo #${id} publicado. Nenhuma ação foi executada no FiveM.`);
        }
        case 'feedback': {
          if (!canUseStaff(i.member, getGuild(), getRoles())) return respond(i, 'Somente a staff pode utilizar /feedback.');
          return staffFeedback(i);
        }
        case 'dm': {
          if (!canManage(i.member, getGuild(), getRoles())) return respond(i, 'Somente a gestão pode utilizar /dm.');
          const user = i.options.getUser('usuario');
          const ok = await safeDm(user.id, { content: clean(i.options.getString('mensagem'), 1900) });
          return respond(i, ok ? `✅ Mensagem enviada para <@${user.id}>.` : 'Não foi possível enviar a DM. O usuário pode ter mensagens privadas bloqueadas.');
        }
        case 'say': {
          if (!canManage(i.member, getGuild(), getRoles())) return respond(i, 'Somente a gestão pode utilizar /say.');
          const channel = i.options.getChannel('canal');
          if (!isSendableTextChannel(channel)) return respond(i, 'Canal inválido.');
          const sent = await channel.send({ content: clean(i.options.getString('mensagem'), 1900), allowedMentions: { parse: [] } });
          await audit('Mensagem enviada pelo comando say', { autor: i.user.id, canal: channel.id, mensagem: sent.id });
          return respond(i, `✅ Mensagem enviada em <#${channel.id}>.`);
        }
        case 'lembrete': {
          if (!canUseStaff(i.member, getGuild(), getRoles())) return respond(i, 'Somente a staff pode criar lembretes.');
          return createReminder(i);
        }
        case 'lembretes': {
          const rows = db.all("SELECT * FROM reminders WHERE status IN ('pending','failed') AND creator_id=? ORDER BY due_at LIMIT 20", i.user.id);
          if (!rows.length) return respond(i, 'Você não possui lembretes ativos.');
          return respond(i, rows.map(r => `#${r.id} • <t:${Math.floor(r.due_at / 1000)}:F> • ${clean(r.message, 100)}`).join('\n').slice(0, 1900));
        }
        case 'cancelar-lembrete': {
          const id = i.options.getInteger('id');
          const item = db.get('SELECT * FROM reminders WHERE id=?', id);
          if (!item || item.status !== 'pending') return respond(i, 'Lembrete não encontrado ou já processado.');
          if (item.creator_id !== i.user.id && !canManage(i.member, getGuild(), getRoles())) return respond(i, 'Você só pode cancelar seus próprios lembretes.');
          db.run("UPDATE reminders SET status='cancelled' WHERE id=?", id);
          await audit('Lembrete cancelado', { lembrete: id, autor: i.user.id });
          return respond(i, `✅ Lembrete #${id} cancelado.`);
        }
        case 'sugestao': {
          const id = await createSuggestion(i.user.id, i.options.getString('texto'));
          return respond(i, `✅ Sua sugestão #${id} foi publicada em <#${getChannels().suggestions}>.`);
        }
        case 'ver-feedback': return feedbackReport(i);
        case 'relatorio-ponto': return staffReport(i);
        case 'relatorio-tickets': return ticketReport(i);
      }
    }
    if (i.isButton()) {
      if (i.customId === 'suggestion:create') {
        return i.showModal(new ModalBuilder().setCustomId('suggestion:submit').setTitle('Enviar sugestão')
          .addComponents(row(new TextInputBuilder().setCustomId('content').setLabel('Descreva sua sugestão').setStyle(TextInputStyle.Paragraph).setRequired(true).setMinLength(10).setMaxLength(1800))));
      }
      if (i.customId.startsWith('suggestion:')) return handleSuggestionButton(i);
      if (i.customId.startsWith('rating-comment:')) {
        const id = Number(i.customId.split(':')[1]);
        const ticket = db.get('SELECT * FROM tickets WHERE id=?', id);
        if (!ticket || ticket.user_id !== i.user.id || ticket.status !== 'closed' || !ticket.rating) return respond(i, 'Comentário de avaliação indisponível.');
        return i.showModal(new ModalBuilder().setCustomId(`rating-comment-submit:${id}`).setTitle('Comentário da avaliação')
          .addComponents(row(new TextInputBuilder().setCustomId('comment').setLabel('Como foi o atendimento?').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000))));
      }
    }
    if (i.isModalSubmit()) {
      if (i.customId === 'suggestion:submit') return submitSuggestionModal(i);
      if (i.customId.startsWith('suggestion:decide:')) {
        if (!i.deferred && !i.replied) await i.deferReply({ flags: MessageFlags.Ephemeral });
        const [, , rawId, status] = i.customId.split(':');
        if (!canManage(i.member, getGuild(), getRoles())) return respond(i, 'Somente a gestão pode decidir sugestões.');
        const id = Number(rawId);
        const item = db.get('SELECT * FROM suggestions WHERE id=? AND status=\'open\'', id);
        if (!item) return respond(i, 'A sugestão já foi decidida ou não existe.');
        db.run('UPDATE suggestions SET status=?,decided_by=?,decision_note=?,updated_at=? WHERE id=? AND status=\'open\'', status, i.user.id,
          clean(i.fields.getTextInputValue('note') ?? '', 800), Date.now(), id);
        await refreshSuggestion(id);
        await audit('Sugestão decidida', { sugestao: id, status, responsavel: i.user.id });
        return respond(i, `✅ Sugestão #${id} ${status === 'approved' ? 'aprovada' : 'reprovada'}.`);
      }
      if (i.customId.startsWith('rating-comment-submit:')) {
        if (!i.deferred && !i.replied) await i.deferReply({ flags: MessageFlags.Ephemeral });
        const id = Number(i.customId.split(':')[1]);
        const ticket = db.get('SELECT * FROM tickets WHERE id=?', id);
        if (!ticket || ticket.user_id !== i.user.id || ticket.status !== 'closed' || !ticket.rating) return respond(i, 'Avaliação indisponível.');
        const comment = clean(i.fields.getTextInputValue('comment'), 1000).trim();
        db.run('UPDATE staff_feedback SET comment=? WHERE ticket_id=? AND reviewer_id=?', comment, id, i.user.id);
        await audit('Comentário de avaliação recebido', { ticket: id, avaliador: i.user.id, atendente: ticket.claimed_by });
        return respond(i, '✅ Obrigado! Seu comentário foi registrado.');
      }
    }
    return false;
  }
  async function startSchedulers() {
    // Delivery is at-least-once: recover reminders interrupted by a process crash.
    db.run("UPDATE reminders SET status='pending' WHERE status='sending'");
    if (reminderTimer) clearInterval(reminderTimer);
    if (statusTimer) clearInterval(statusTimer);
    reminderTimer = setInterval(() => deliverDueReminders().catch(error => console.error('[Lembretes] Falha:', error.code ?? error.name)), 10000);
    statusTimer = setInterval(() => refreshBotStatus().catch(error => console.error('[Status do bot] Falha:', error.code ?? error.name)), 60000);
    reminderTimer.unref?.(); statusTimer.unref?.();
    await deliverDueReminders();
    await refreshBotStatus().catch(error => console.error('[Status do bot] Falha:', error.code ?? error.name));
  }
  async function stopSchedulers() {
    if (reminderTimer) clearInterval(reminderTimer);
    if (statusTimer) clearInterval(statusTimer);
  }
  client.on('messageCreate', async message => {
    if (!message.guildId || message.guildId !== getGuild()?.id || message.author.bot) return;
    try {
      const ticket = db.get("SELECT * FROM tickets WHERE channel_id=? AND status='open'", message.channelId);
      if (!ticket || message.author.id === ticket.user_id) return;
      if (message.mentions.users.has(ticket.user_id)) {
        const preview = clean(message.content || 'A equipe mencionou você no atendimento.', 700);
        await safeDm(ticket.user_id, { content: `🔔 A equipe respondeu no ticket #${ticket.id}.\n${preview}\nhttps://discord.com/channels/${message.guildId}/${message.channelId}/${message.id}` });
      }
    } catch (error) { console.error('[Notificação de ticket] Falha:', error.code ?? error.name); }
  });
  client.on('messageDelete', async message => {
    if (!message.guildId || message.guildId !== getGuild()?.id || message.author?.bot) return;
    try {
      if (message.channel?.topic?.startsWith('avenida:ticket:')) return;
      await audit('Mensagem apagada', { canal: message.channelId, autor: message.author?.id, mensagem: message.id, conteudo: clean(message.content, 800) });
    } catch (error) { console.error('[Logs] Falha ao registrar mensagem apagada:', error.code ?? error.name); }
  });
  client.on('messageUpdate', async (before, after) => {
    if (!after.guildId || after.guildId !== getGuild()?.id || after.author?.bot || before.content === after.content) return;
    try {
      if (after.channel?.topic?.startsWith('avenida:ticket:')) return;
      await audit('Mensagem editada', { canal: after.channelId, autor: after.author?.id, mensagem: after.id, antes: clean(before.content, 500), depois: clean(after.content, 500) });
    } catch (error) { console.error('[Logs] Falha ao registrar mensagem editada:', error.code ?? error.name); }
  });
  client.on('guildMemberUpdate', async (before, after) => {
    if (after.guild.id !== getGuild()?.id) return;
    const oldRoles = [...before.roles.cache.keys()].sort().join(',');
    const newRoles = [...after.roles.cache.keys()].sort().join(',');
    if (oldRoles === newRoles && before.nickname === after.nickname) return;
    try { await audit('Membro atualizado', { usuario: after.id, apelidoAnterior: before.nickname, apelidoAtual: after.nickname, cargosAntes: oldRoles, cargosDepois: newRoles }); }
    catch (error) { console.error('[Logs] Falha ao registrar atualização de membro:', error.code ?? error.name); }
  });
  client.on('guildMemberRemove', async member => {
    if (member.guild.id !== getGuild()?.id) return;
    try {
      let linked = null;
      try { linked = db.get('SELECT name FROM game_tokens WHERE discord=? LIMIT 1', member.id); } catch {}
      await audit('Membro saiu do Discord', { usuario: member.id, nome: member.user?.tag ?? member.user?.username ?? 'indisponível', vinculacaoFiveM: Boolean(linked), acao: linked ? 'Revisar remoção de whitelist manualmente; nenhuma alteração automática foi executada.' : 'Nenhum vínculo local conhecido.' });
      if (linked) await moderationAudit('Revisão manual de whitelist após saída do Discord', { usuario: member.id, personagem: linked.name ?? null, aviso: 'Remova a whitelist manualmente após confirmar o vínculo no QBOX.' });
    } catch (error) { console.error('[Logs] Falha ao registrar saída:', error.code ?? error.name); }
  });
  return { handle, startSchedulers, stopSchedulers, welcomeMember, refreshBotStatus, recordTicketRating };
}
