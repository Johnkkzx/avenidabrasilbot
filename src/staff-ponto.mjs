// Discord staff timecard. The panel itself is published and managed only by /painel.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, Events } from 'discord.js';
import { Store } from './store.mjs';
import { memberHasAnyRole } from './core.mjs';
import { staffPointRoleIds } from './ticket-policy.mjs';

export function installStaffPoint(client, { guildId, getConfig }) {
  const db = new Store('data/avenida.sqlite');
  db.db.exec(`CREATE TABLE IF NOT EXISTS staff_points(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    duration_ms INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_open_staff_point
  ON staff_points(user_id) WHERE ended_at IS NULL;`);

  let guild = null;
  let tail = Promise.resolve();
  const roles = () => getConfig()?.roles ?? {};
  const roleIds = () => staffPointRoleIds(roles()).filter(id => /^\d{17,20}$/.test(String(id ?? '')));
  const permitted = member => Boolean(member && (member.id === guild?.ownerId || memberHasAnyRole(member, roleIds())));
  const duration = ms => {
    const total = Math.max(0, Math.floor(ms / 60000));
    return `${Math.floor(total / 60)}h ${total % 60}min`;
  };
  const row = (...components) => new ActionRowBuilder().addComponents(...components);

  function payload(spec = {}) {
    const active = db.all('SELECT * FROM staff_points WHERE ended_at IS NULL ORDER BY started_at');
    const ranking = db.all(`SELECT user_id,display_name,SUM(COALESCE(duration_ms,0)) total
      FROM staff_points WHERE ended_at IS NOT NULL GROUP BY user_id ORDER BY total DESC LIMIT 10`);
    const activeText = active.length
      ? active.map(p => `🟢 **${p.display_name}** — desde <t:${Math.floor(p.started_at / 1000)}:R>`).join('\n')
      : 'Nenhum staff está em ponto agora.';
    const rankingText = ranking.length
      ? ranking.map((p, i) => `${i + 1}. **${p.display_name}** — ${duration(p.total)}`).join('\n')
      : 'Ainda não há horas encerradas.';
    const embed = new EmbedBuilder()
      .setColor(spec.color || '#e31b23')
      .setTitle(spec.title || '⏱️ Bate-ponto da Staff • Avenida Brasil')
      .setDescription(spec.text || 'Registre o início e o encerramento do expediente. O bot calcula as horas automaticamente e mantém o ranking.')
      .addFields(
        { name: 'Pontos ativos', value: activeText.slice(0, 1024) },
        { name: 'Ranking de horas', value: rankingText.slice(0, 1024) }
      )
      .setFooter({ text: spec.footer || 'Avenida Brasil • Registro automático' })
      .setTimestamp(new Date());
    return {
      embeds: [embed],
      components: [row(
        new ButtonBuilder().setCustomId('staffponto:start').setLabel('▶️ Iniciar ponto').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('staffponto:end').setLabel('⏹️ Encerrar ponto').setStyle(ButtonStyle.Danger)
      )],
      allowedMentions: { parse: [] }
    };
  }

  client.avenidaPanelRenderers ??= new Map();
  client.avenidaPanelRenderers.set('staff-ponto', spec => payload(spec));

  // Atualiza somente uma mensagem que já foi criada/registrada pelo /painel.
  // Nunca publica ou recria painéis automaticamente.
  async function refresh() {
    if (!guild) return false;
    const panel = db.get("SELECT * FROM panels WHERE kind='staff-ponto' ORDER BY id DESC LIMIT 1");
    if (!panel) return false;
    const channel = await guild.channels.fetch(panel.channel_id).catch(() => null);
    if (!channel?.messages) return false;
    const message = await channel.messages.fetch(panel.message_id).catch(error => {
      if (error.code === 10008) return null;
      throw error;
    });
    if (!message) return false;
    await message.edit(payload(JSON.parse(panel.spec || '{}')));
    return true;
  }

  async function respond(interaction, content) {
    const body = { content, components: [], allowedMentions: { parse: [] } };
    if (interaction.deferred || interaction.replied) return interaction.editReply(body);
    return interaction.reply({ ...body, flags: MessageFlags.Ephemeral });
  }

  async function handle(interaction) {
    if (interaction.guildId !== guildId || !['staffponto:start', 'staffponto:end'].includes(interaction.customId)) return;
    if (!guild) guild = await client.guilds.fetch(guildId);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const member = await guild.members.fetch(interaction.user.id);
    if (!permitted(member)) return respond(interaction, 'Somente membros com o cargo autorizado podem bater ponto.');

    const job = tail.then(async () => {
      const open = db.get('SELECT * FROM staff_points WHERE user_id=? AND ended_at IS NULL', interaction.user.id);
      if (interaction.customId === 'staffponto:start') {
        if (open) return respond(interaction, `Você já está em ponto desde <t:${Math.floor(open.started_at / 1000)}:R>.`);
        db.run('INSERT INTO staff_points(user_id,display_name,started_at) VALUES(?,?,?)', interaction.user.id, member.displayName, Date.now());
        db.audit('Ponto iniciado', { responsavel: interaction.user.id });
        await refresh();
        return respond(interaction, '✅ Ponto iniciado. Bom expediente!');
      }
      if (!open) return respond(interaction, 'Você não possui um ponto aberto.');
      const ended = Date.now();
      const elapsed = ended - open.started_at;
      db.run('UPDATE staff_points SET ended_at=?,duration_ms=?,display_name=? WHERE id=?', ended, elapsed, member.displayName, open.id);
      db.audit('Ponto encerrado', { responsavel: interaction.user.id, duracao: duration(elapsed) });
      await refresh();
      return respond(interaction, `✅ Ponto encerrado. Tempo registrado: **${duration(elapsed)}**.`);
    });
    tail = job.catch(() => {});
    await job;
  }

  client.on(Events.InteractionCreate, interaction => {
    handle(interaction).catch(async error => {
      console.error('[Bate-ponto] ' + (error.code ?? error.name));
      try { await respond(interaction, 'Não foi possível atualizar o ponto. Consulte a equipe.'); } catch {}
    });
  });
  client.once(Events.ClientReady, async () => {
    guild = await client.guilds.fetch(guildId);
    console.info('[Bate-ponto] Interações carregadas. O painel é publicado pelo /painel.');
  });
}
