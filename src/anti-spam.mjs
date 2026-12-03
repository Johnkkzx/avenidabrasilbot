import fs from 'node:fs';
import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, Events } from 'discord.js';
import { isSendableTextChannel, memberHasAnyRole } from './core.mjs';

export function installTrap(client, { guildId, getConfig }) {
  fs.mkdirSync('data', { recursive: true });
  const bans = new Map();
  let guild = null;
  const config = () => getConfig() ?? {};
  const roles = () => config().roles ?? {};
  const channels = () => config().channels ?? {};
  const row = (...components) => new ActionRowBuilder().addComponents(...components);
  const state = { enabled: false, updatedAt: null, reason: 'Aguardando configuração do /menu' };

  function save() {
    state.updatedAt = new Date().toISOString();
    fs.writeFileSync('data/anti-spam-status.json', JSON.stringify(state, null, 2));
  }

  function panelPayload(spec = {}) {
    const embed = new EmbedBuilder()
      .setColor(spec.color || '#e31b23')
      .setTitle(spec.title || '🌕 ATENÇÃO — CANAL ANTI-SPAM')
      .setDescription(spec.text || '⛔ **NÃO ENVIE MENSAGENS NESTE CANAL.**\n\nMensagens enviadas neste canal por membros sem o cargo autorizado serão removidas e poderão resultar em banimento automático.\n\n🧪 **Não faça testes.** Não envie textos, emojis, imagens ou links.\n\n🔒 Uso exclusivo da Direção. Para atendimento, abra um ticket.')
      .setFooter({ text: spec.footer || 'Avenida Brasil • Proteção automática' });
    if (spec.imagePath && fs.existsSync(spec.imagePath)) embed.setImage('attachment://anti-spam-banner.gif');
    return {
      embeds: [embed],
      files: spec.imagePath && fs.existsSync(spec.imagePath) ? [{ attachment: spec.imagePath, name: 'anti-spam-banner.gif' }] : [],
      components: [row(new ButtonBuilder().setCustomId('antispam:notice').setLabel('Entendi').setStyle(ButtonStyle.Secondary).setDisabled(true))],
      allowedMentions: { parse: [] }
    };
  }
  client.avenidaPanelRenderers ??= new Map();
  client.avenidaPanelRenderers.set('antispam-warning', spec => panelPayload(spec));
  client.avenidaConfigHooks ??= new Map();

  async function refreshStatus() {
    const channelId = channels().antiTrap;
    const logChannelId = channels().logs;
    const directorRoleId = roles().director;
    if (!guild || !/^\d{17,20}$/.test(String(channelId ?? '')) || !/^\d{17,20}$/.test(String(directorRoleId ?? ''))) {
      state.enabled = false;
      state.reason = 'Configure o canal anti-spam e o cargo Diretor pelo /menu.';
      save();
      return false;
    }
    if (channelId === logChannelId) {
      state.enabled = false;
      state.reason = 'O canal anti-spam não pode ser o canal de logs.';
      save();
      return false;
    }
    const trap = await guild.channels.fetch(channelId).catch(() => null);
    if (!isSendableTextChannel(trap)) {
      state.enabled = false;
      state.reason = 'O canal selecionado não existe ou não é um canal de texto.';
      save();
      return false;
    }
    const me = await guild.members.fetchMe();
    state.canBan = me.permissions.has('BanMembers');
    state.canDelete = Boolean(trap.permissionsFor(me)?.has('ManageMessages'));
    state.enabled = state.canBan && state.canDelete;
    state.channelId = channelId;
    state.directorRoleId = directorRoleId;
    state.reason = state.enabled ? 'Ativo' : 'Faltam permissões Ban Members e/ou Manage Messages.';
    save();
    return state.enabled;
  }

  async function log(message, member, deleted, result) {
    const channelId = channels().moderationLogs || channels().logs;
    if (!/^\d{17,20}$/.test(String(channelId ?? ''))) return;
    const record = { at: new Date().toISOString(), user: message.author.id, message: message.id, deleted, result };
    fs.appendFileSync('data/anti-spam-events.jsonl', JSON.stringify(record) + '\n');
    try {
      const target = await guild.channels.fetch(channelId).catch(() => null);
      if (!isSendableTextChannel(target)) return;
      const embed = new EmbedBuilder().setTitle('🛡️ Proteção anti-spam')
        .setColor(result === 'banido' ? '#b42318' : '#d97706')
        .addFields(
          { name: 'Membro', value: `${member?.displayName ?? message.author.username} (<@${message.author.id}>)` },
          { name: 'Canal monitorado', value: `<#${channels().antiTrap}>` },
          { name: 'Mensagem removida', value: deleted ? 'Sim' : 'Não — verifique as permissões' },
          { name: 'Resultado', value: String(result).slice(0, 900) }
        ).setFooter({ text: 'Avenida Brasil • Auditoria de segurança' }).setTimestamp(new Date());
      await target.send({ embeds: [embed], allowedMentions: { parse: [] } });
    } catch (error) {
      console.error('[Anti-spam] Registro privado indisponível: ' + (error.code ?? error.name));
    }
  }

  async function onMessage(message) {
    const channelId = channels().antiTrap;
    const directorRoleId = roles().director;
    if (!state.enabled || !channelId || message.guildId !== guildId || message.channelId !== channelId || message.author.id === client.user?.id) return;
    let member;
    try { member = await message.guild.members.fetch({ user: message.author.id, force: true }); }
    catch (error) { if (![10007, 10013].includes(error.code)) throw error; }
    if (message.author.id === message.guild.ownerId || memberHasAnyRole(member, [directorRoleId])) return;
    let deleted = false;
    try { await message.delete(); deleted = true; } catch (error) { if (error.code === 10008) deleted = true; }
    if (bans.has(message.author.id)) { await bans.get(message.author.id); return; }
    const task = (async () => {
      let result;
      if (message.webhookId) result = 'Mensagem de webhook apagada; não há membro para banir';
      else if (!member) result = 'Autor já não é membro do servidor';
      else {
        try { await message.guild.members.ban(message.author.id, { deleteMessageSeconds: 0, reason: 'Mensagem enviada no canal de armadilha anti-spam' }); result = 'banido'; }
        catch (error) { result = 'Banimento não aplicado: ' + (error.code ?? error.name) + ' (verifique permissão e hierarquia de cargos)'; }
      }
      await log(message, member, deleted, result);
    })();
    bans.set(message.author.id, task);
    try { await task; } finally { const timer = setTimeout(() => bans.delete(message.author.id), 60000); timer.unref(); }
  }

  client.avenidaConfigHooks.set('channel:antiTrap', refreshStatus);
  client.avenidaConfigHooks.set('role:director', refreshStatus);
  client.on(Events.MessageCreate, message => onMessage(message).catch(error => console.error('[Anti-spam] Falha: ' + (error.code ?? error.name))));
  client.once(Events.ClientReady, async () => {
    try { guild = await client.guilds.fetch(guildId); await refreshStatus(); console.log('[Anti-spam] Interações carregadas; painel publicado pelo /painel.'); }
    catch (error) { state.enabled = false; state.reason = error.code ?? error.name; save(); console.error('[Anti-spam] ' + state.reason); }
  });
  return { onMessage, state, refreshStatus };
}
