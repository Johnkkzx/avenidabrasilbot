import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags, Events } from 'discord.js';
import { Store } from './store.mjs';
import { memberHasAnyRole } from './core.mjs';

export function installJobs(client, { guildId, getConfig }) {
  const db = new Store('data/avenida.sqlite');
  let guild = null;
  let tail = Promise.resolve();
  const initial = '⚡ Eletricista\n🚗 Uber\n🛵 Motoboy\n🚕 Taxista\n🚌 Motorista de ônibus\n🚛 Caminhoneiro\n⛏️ Minerador\n🔥 Entregador de gás\n📮 Carteiro\n♻️ Lixeiro\n🛢️ Petrolífera';
  const roles = () => getConfig()?.roles ?? {};
  const text = () => db.setting('jobsText', initial);
  const row = (...components) => new ActionRowBuilder().addComponents(...components);
  const permitted = interaction => interaction.user.id === guild?.ownerId || memberHasAnyRole(interaction.member, [roles().director, roles().admin, roles().coordinator, roles().supervisor]);

  function payload(spec = {}) {
    const embed = new EmbedBuilder().setColor(spec.color || '#e31b23')
      .setTitle(spec.title || '💼 Trabalhos dentro da cidade')
      .setDescription(spec.text || text())
      .setFooter({ text: spec.footer || 'Avenida Brasil • Trabalhos legais' });
    return { embeds: [embed], components: [row(new ButtonBuilder().setCustomId('jobs:edit').setLabel('✏️ Editar texto').setStyle(ButtonStyle.Secondary))], allowedMentions: { parse: [] } };
  }
  client.avenidaPanelRenderers ??= new Map();
  client.avenidaPanelRenderers.set('trabalhos', spec => payload(spec));

  async function refresh() {
    if (!guild) return false;
    const panels = db.all("SELECT * FROM panels WHERE kind='trabalhos' ORDER BY id");
    for (const panel of panels) {
      const channel = await guild.channels.fetch(panel.channel_id).catch(() => null);
      const message = await channel?.messages.fetch(panel.message_id).catch(error => error.code === 10008 ? null : Promise.reject(error));
      if (message) await message.edit(payload(JSON.parse(panel.spec || '{}')));
    }
    return panels.length > 0;
  }
  async function respond(interaction, content) {
    const body = { content, components: [], allowedMentions: { parse: [] } };
    if (interaction.deferred || interaction.replied) return interaction.editReply(body);
    return interaction.reply({ ...body, flags: MessageFlags.Ephemeral });
  }
  async function handle(interaction) {
    if (interaction.guildId !== guildId || !['jobs:edit', 'jobs:save'].includes(interaction.customId)) return;
    if (!guild) guild = await client.guilds.fetch(guildId);
    if (!permitted(interaction)) return respond(interaction, 'Somente a gestão pode editar os trabalhos.');
    if (interaction.customId === 'jobs:edit') {
      return interaction.showModal(new ModalBuilder().setCustomId('jobs:save').setTitle('Editar trabalhos da cidade')
        .addComponents(row(new TextInputBuilder().setCustomId('text').setLabel('Texto do painel').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(4000).setValue(text()))));
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const next = interaction.fields.getTextInputValue('text').trim();
    if (!next) return respond(interaction, 'Informe pelo menos um trabalho.');
    const job = tail.then(async () => {
      db.set('jobsText', next);
      await refresh();
      db.audit('Trabalhos editados', { responsavel: interaction.user.id });
      return respond(interaction, '✅ Texto atualizado no painel publicado pelo /painel.');
    });
    tail = job.catch(() => {});
    return job;
  }
  client.on(Events.InteractionCreate, interaction => handle(interaction).catch(async error => {
    console.error('[Trabalhos] ' + (error.code ?? error.name));
    try { await respond(interaction, 'Não foi possível atualizar. Procure a equipe.'); } catch {}
  }));
  client.once(Events.ClientReady, async () => { guild = await client.guilds.fetch(guildId); });
}
