import { isSendableTextChannel } from './core.mjs';
import { parseHttpUrl } from './url-utils.mjs';
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags,
  ModalBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder,
  ChannelSelectMenuBuilder, RoleSelectMenuBuilder, ChannelType
} from 'discord.js';

const row = (...components) => new ActionRowBuilder().addComponents(...components);
const button = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const textInput = (id, label, value = '', options = {}) => {
  const input = new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45))
    .setStyle(options.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
    .setRequired(Boolean(options.required)).setMaxLength(options.max ?? 1000);
  if (value) input.setValue(String(value).slice(0, options.max ?? 1000));
  if (options.placeholder) input.setPlaceholder(options.placeholder.slice(0, 100));
  return input;
};
const idPattern = /^\d{17,20}$/;
const humanize = key => String(key).replace(/([A-Z])/g, ' $1').replaceAll('_', ' ').replaceAll('-', ' ').replace(/^./, c => c.toUpperCase());
const channelInfo = {
  tickets: ['Painel de abertura de tickets', 'Canal usado no link e no fluxo de abertura dos tickets.'],
  ticketHistory: ['Histórico de tickets', 'Canal privado para histórico dos atendimentos encerrados.'],
  logs: ['Logs gerais', 'Registros administrativos e eventos do bot.'],
  moderationLogs: ['Logs da moderação', 'Advertências, banimentos e ações da moderação.'],
  allowlist: ['Painel de allowlist', 'Canal público onde o jogador inicia a inscrição.'],
  review: ['Análise da allowlist', 'Canal privado onde a equipe recebe e avalia inscrições.'],
  allowlistLogs: ['Logs da allowlist', 'Registro de aprovações e reprovações da allowlist.'],
  warnings: ['Canal de advertências', 'Destino dos registros do comando /adv.'],
  bans: ['Canal de banimentos', 'Destino dos registros do comando /ban.'],
  punishmentResults: ['Canal de resultados', 'Destino dos registros do comando /resultss.'],
  suggestions: ['Sugestões', 'Canal onde as sugestões são publicadas.'],
  welcome: ['Boas-vindas', 'Canal onde o bot cumprimenta novos membros.'],
  cityLogs: ['Central de logs da cidade', 'Canal privado para consultas de logs do FiveM.']
};
const roleInfo = {
  director: ['Diretor', 'Cargo mais alto da hierarquia administrativa.'],
  coordinator: ['Coordenador', 'Coordenação da equipe.'],
  supervisor: ['Supervisor', 'Supervisão e gestão de categorias restritas.'],
  admin: ['Administrador', 'Administração geral.'],
  moderator: ['Moderador', 'Moderação e registros administrativos.'],
  support: ['Suporte', 'Atendimento de tickets comuns.'],
  apprentice: ['Aprendiz', 'Equipe em treinamento.'],
  staffPoint: ['Staff autorizado / ponto', 'Cargo principal autorizado a bater ponto e executar punições.'],
  finance: ['Financeiro', 'Acesso aos atendimentos financeiros.'],
  citizen: ['Cidadão', 'Cargo atribuído após aprovação final da allowlist.'],
  visitor: ['Visitante', 'Cargo inicial de membros não liberados.'],
  waitingInterview: ['Aguardando entrevista', 'Cargo atribuído após aprovação da primeira etapa da allowlist.']
};
const categoryInfo = {
  suporte: ['Suporte', 'Categoria onde são criados tickets de suporte.'],
  financeiro: ['Financeiro', 'Categoria restrita de atendimento financeiro.'],
  recurso_banimento: ['Recorrer banimento', 'Categoria para recursos de banimento.'],
  denuncia: ['Denúncias', 'Categoria para denúncias comuns.'],
  denuncia_staff: ['Denúncias Staff', 'Categoria restrita para denúncias sobre a equipe.'],
  parceria: ['Parcerias', 'Categoria restrita para solicitações de parceria.'],
  allowlistCategory: ['Categoria da allowlist', 'Categoria privada onde os canais de avaliação da allowlist são criados.']
};
const panelTypes = [
  ['ticket', 'Abertura de tickets', 'tickets'], ['allowlist', 'Inscrição de allowlist', 'allowlist'],
  ['staff-ponto', 'Bate-ponto', 'staffPay'], ['hierarchy', 'Hierarquia', 'hierarchy'],
  ['conexao', 'Status do servidor FiveM', 'connection'], ['status-bot', 'Status do bot', 'botStatus'],
  ['suggestions', 'Sugestões', 'suggestions'], ['trabalhos', 'Trabalhos da cidade', 'jobs'],
  ['empresas', 'Empresas', 'businesses'], ['organizacoes', 'Organizações', 'organizations'], ['comunidades', 'Comunidades / favelas', 'community'],
  ['central-logs', 'Central de logs da cidade', 'cityLogs'], ['antispam-warning', 'Aviso do canal anti-spam', 'antiTrap'], ['regras', 'Regras', 'rules'],
  ['comandos', 'Guia de comandos', 'comandos'], ['passaporte', 'Passaporte', 'passport'],
  ['booster', 'Boosters', 'booster'], ['criadores', 'Criadores', 'criadores'],
  ['parcerias', 'Parcerias', 'parcerias'], ['loja', 'Loja', 'loja'],
  ['invite', 'Convite', 'invite'], ['social', 'Redes sociais', 'social'],
  ['proposal', 'Proposta', 'proposal'], ['personalizado', 'Personalizado', null]
];

export function installAdminInterfaces({ client, db, getGuild, getConfig, saveConfig, publishPanel, updatePanel, audit, canManage, onConfigChanged }) {
  const cfg = () => getConfig();
  const ephemeral = { flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
  const respond = async (i, payload) => {
    if (typeof payload === 'string') payload = { content: payload };
    const data = { ...ephemeral, ...payload };
    if (i.deferred || i.replied) return i.editReply(data);
    return i.reply(data);
  };
  const isNativeAdmin = i => i.user.id === getGuild()?.ownerId || i.memberPermissions?.has?.('Administrator') || i.member?.permissions?.has?.('Administrator');
  const setupComplete = () => Boolean(cfg().setupComplete);
  const allowed = i => setupComplete() ? canManage(i.member, getGuild(), cfg().roles) : isNativeAdmin(i);
  const roleKeys = () => Object.keys(cfg().roles ?? {}).filter(k => k !== 'staff' && typeof cfg().roles[k] !== 'object');
  const channelMenuKeys = ['tickets','ticketHistory','logs','moderationLogs','allowlist','review','allowlistLogs','warnings','bans','punishmentResults','suggestions','welcome','cityLogs'];
  const channelKeys = () => channelMenuKeys.filter(k => Object.hasOwn(cfg().channels ?? {}, k));
  const categoryKeys = () => [...Object.keys(cfg().channels?.ticketCategories ?? {}), 'allowlistCategory'];
  const save = async next => saveConfig(next);
  const embed = (title, description) => new EmbedBuilder().setColor(cfg().color || '#e31b23').setTitle(title).setDescription(description)
    .setFooter({ text: `${cfg().botName || 'Avenida Brasil'} • Painel administrativo` }).setTimestamp(new Date());
  const roleLabel = key => roleInfo[key]?.[0] ?? humanize(key);
  const channelLabel = key => channelInfo[key]?.[0] ?? humanize(key);
  const categoryLabel = key => categoryInfo[key]?.[0] ?? humanize(key);
  const currentValue = (type, key) => type === 'role' ? cfg().roles?.[key] : type === 'category' ? (key === 'allowlistCategory' ? cfg().channels?.allowlistCategory : cfg().channels?.ticketCategories?.[key]) : cfg().channels?.[key];

  async function menuHome(i) {
    if (!allowed(i)) return respond(i, 'Durante a configuração inicial, somente o proprietário ou um Administrador nativo do Discord pode usar o /menu.');
    const status = setupComplete() ? 'Configuração inicial validada.' : 'Configuração inicial em andamento.';
    return respond(i, {
      embeds: [embed('⚙️ MENU • CONFIGURAÇÕES', `${status}\n\nEscolha **o que você quer configurar**. Depois selecione o cargo ou canal diretamente na lista do Discord.\n\nExemplo: **Canais → Bate-ponto → escolher canal**. Você não precisa copiar ou digitar IDs.`)],
      components: [
        row(button('menu:group:roles', 'Cargos', ButtonStyle.Primary), button('menu:group:channels', 'Canais', ButtonStyle.Primary), button('menu:group:categories', 'Categorias', ButtonStyle.Primary)),
        row(button('menu:group:server', 'Servidor / RR'), button('menu:group:welcome', 'Boas-vindas'), button('menu:group:integration', 'Integrações')),
        row(button('menu:group:general', 'Identidade visual'), button('menu:finish', 'Validar configuração', ButtonStyle.Success))
      ]
    });
  }

  async function showFieldGroup(i, group, page = 0) {
    const keys = group === 'roles' ? roleKeys() : group === 'channels' ? channelKeys() : categoryKeys();
    const pageCount = Math.max(1, Math.ceil(keys.length / 25));
    const currentPage = Math.max(0, Math.min(pageCount - 1, Number(page) || 0));
    const slice = keys.slice(currentPage * 25, currentPage * 25 + 25);
    const label = group === 'roles' ? roleLabel : group === 'channels' ? channelLabel : categoryLabel;
    const type = group === 'roles' ? 'cargo' : group === 'channels' ? 'canal' : 'categoria';
    const lines = slice.map(key => { const typeKey = group === 'roles' ? 'role' : group === 'categories' ? 'category' : 'channel'; const value = currentValue(typeKey, key); return `${value ? '🟢' : '⚪'} **${label(key)}**${value ? ` — ${typeKey === 'role' ? `<@&${value}>` : `<#${value}>`}` : ' — não configurado'}`; }).join('\n');
    const select = new StringSelectMenuBuilder().setCustomId(`menu:pick:${group}:${currentPage}`)
      .setPlaceholder(`Escolha a funcionalidade (${type})…`)
      .addOptions(slice.map(key => ({
        label: label(key).slice(0, 100), value: key,
        description: currentValue(group === 'roles' ? 'role' : group === 'categories' ? 'category' : 'channel', key) ? 'Já configurado • clique para substituir' : 'Ainda não configurado • clique para escolher'
      })));
    const components = [row(select)];
    if (pageCount > 1) components.push(row(
      button(`menu:page:${group}:${currentPage - 1}`, '◀ Anterior').setDisabled(currentPage === 0),
      button(`menu:page:${group}:${currentPage + 1}`, 'Próxima ▶').setDisabled(currentPage >= pageCount - 1)
    ));
    components.push(row(button('menu:home', 'Voltar')));
    const title = group === 'roles' ? 'CARGOS POR FUNÇÃO' : group === 'channels' ? 'QUAL FUNCIONALIDADE VOCÊ QUER CONFIGURAR?' : 'CATEGORIAS E ÁREAS PRIVADAS';
    return respond(i, { embeds: [embed(`${title} • ${currentPage + 1}/${pageCount}`, `${lines}\n\nSelecione a funcionalidade. Na próxima etapa, escolha o item diretamente pelo seletor do Discord.`)], components });
  }

  async function showDiscordPicker(i, type, key) {
    const current = currentValue(type, key);
    const label = type === 'role' ? roleLabel(key) : type === 'category' ? categoryLabel(key) : channelLabel(key);
    const customId = type === 'role' ? `menu:selectrole:${key}` : `menu:selectchannel:${type}:${key}`;
    let picker;
    if (type === 'role') {
      picker = new RoleSelectMenuBuilder().setCustomId(customId).setPlaceholder(`Selecione o cargo para ${label}`).setMinValues(1).setMaxValues(1);
    } else {
      picker = new ChannelSelectMenuBuilder().setCustomId(customId).setPlaceholder(`Selecione o canal para ${label}`).setMinValues(1).setMaxValues(1);
      picker.setChannelTypes(type === 'category' ? ChannelType.GuildCategory : ChannelType.GuildText, ...(type === 'category' ? [] : [ChannelType.GuildAnnouncement]));
    }
    const description = current ? `Atual: ${type === 'role' ? `<@&${current}>` : type === 'category' ? `<#${current}>` : `<#${current}>`}. Escolha outro para substituir.` : 'Ainda não há nenhum item definido para essa funcionalidade.';
    return respond(i, { embeds: [embed(`CONFIGURAR • ${label}`, `${description}\n\nAbra o seletor abaixo e marque o cargo/canal desejado. Não precisa digitar ID.`)], components: [row(picker), row(button(`menu:clear:${type}:${key}`, 'Limpar configuração', ButtonStyle.Danger), button(`menu:back:${type === 'role' ? 'roles' : type === 'category' ? 'categories' : 'channels'}`, 'Voltar'))] });
  }

  async function applyConfigChange(type, key, id, actor) {
    if (type === 'channel' && key === 'welcome') {
      const previous = db.setting('welcomeConfig', {});
      db.set('welcomeConfig', { ...previous, channelId: id, enabled: Boolean(id) });
    }
    await audit('Configuração alterada', { funcionalidade: type === 'role' ? roleLabel(key) : type === 'category' ? categoryLabel(key) : channelLabel(key), item: id || 'Removido', responsavel: actor });
    try { await onConfigChanged?.({ type, key, id }); }
    catch (error) { console.error(`[Configuração] ${key} salva, mas a aplicação automática falhou: ${error.code ?? error.name ?? error.message}`); }
  }

  async function saveSelected(i, type, key, id) {
    const next = structuredClone(cfg());
    if (id && !idPattern.test(id)) return respond(i, 'A seleção retornou um ID inválido. Nada foi alterado.');
    if (id && type === 'role') {
      const role = await getGuild().roles.fetch(id).catch(() => null);
      if (!role) return respond(i, 'Esse cargo não existe mais no servidor. Nada foi alterado.');
      next.roles[key] = role.id;
    } else if (type === 'role') next.roles[key] = '';
    else {
      const channel = id ? await getGuild().channels.fetch(id).catch(() => null) : null;
      if (id && type === 'category' && channel?.type !== ChannelType.GuildCategory) return respond(i, 'Escolha uma categoria do Discord. Nada foi alterado.');
      if (id && type === 'channel' && !isSendableTextChannel(channel)) return respond(i, 'Escolha um canal de texto que permita enviar mensagens. Nada foi alterado.');
      if (type === 'category' && key === 'allowlistCategory') next.channels.allowlistCategory = id || '';
      else if (type === 'category') next.channels.ticketCategories[key] = id || '';
      else next.channels[key] = id || '';
    }
    await save(next);
    await applyConfigChange(type, key, id || '', i.user.id);
    const mention = !id ? 'configuração removida' : type === 'role' ? `<@&${id}>` : `<#${id}>`;
    return respond(i, `✅ **${type === 'role' ? roleLabel(key) : type === 'category' ? categoryLabel(key) : channelLabel(key)}**: ${mention}.`);
  }

  async function showSettingModal(i, type) {
    const c = cfg();
    let title = 'Configuração'; let fields = [];
    if (type === 'server') {
      title = 'Servidor FiveM e RR';
      fields = [
        textInput('address', 'IP/domínio:porta', c.serverAddress, { required: false, max: 150 }),
        textInput('connect', 'URL de conexão HTTPS', c.connectUrl, { required: false, max: 500 }),
        textInput('status', 'Endpoint base HTTP(S) opcional', c.statusEndpoint, { required: false, max: 500 }),
        textInput('rr', 'Próximo RR / horário', c.nextRR, { required: false, max: 100 })
      ];
    } else if (type === 'welcome') {
      const w = db.setting('welcomeConfig', {});
      title = 'Boas-vindas • mensagem e visual';
      fields = [
        textInput('title', 'Título', w.title || 'Bem-vindo(a)!', { required: false, max: 256 }),
        textInput('message', 'Mensagem: {user}, {username}, {count}, {server}', w.message || 'Olá {user}, seja bem-vindo(a) ao {server}!', { required: false, max: 1000, paragraph: true }),
        textInput('color', 'Cor hexadecimal', w.color || c.color, { required: false, max: 7 }),
        textInput('image', 'URL HTTPS da imagem (opcional)', w.image || '', { required: false, max: 500 }),
        textInput('thumbnail', 'URL HTTPS da miniatura (opcional)', w.thumbnail || '', { required: false, max: 500 })
      ];
    } else if (type === 'integration') {
      title = 'Integrações';
      fields = [
        textInput('endpoint', 'Endpoint QBOX (opcional; sem segredo)', c.qboxBridgeUrl || '', { required: false, max: 500 }),
        textInput('rr', 'Observação do próximo RR', c.nextRR || '', { required: false, max: 100 })
      ];
    } else {
      title = 'Identidade visual';
      fields = [
        textInput('city', 'Nome da cidade', c.cityName, { required: false, max: 100 }),
        textInput('bot', 'Nome do bot', c.botName, { required: false, max: 100 }),
        textInput('color', 'Cor principal hexadecimal', c.color, { required: false, max: 7 }),
        textInput('rules', 'URL HTTPS das regras', c.rulesUrl, { required: false, max: 500 })
      ];
    }
    return i.showModal(new ModalBuilder().setCustomId(`menu:save:${type}`).setTitle(title.slice(0, 45)).addComponents(...fields.map(field => row(field))));
  }

  async function saveSetting(i, type) {
    const next = structuredClone(cfg());
    if (type === 'server') {
      const address = i.fields.getTextInputValue('address').trim();
      const connect = i.fields.getTextInputValue('connect').trim();
      const status = i.fields.getTextInputValue('status').trim();
      const rr = i.fields.getTextInputValue('rr').trim();
      if (address && !/^[a-z0-9.\-:\[\]]+$/i.test(address)) return respond(i, 'Endereço FiveM inválido. Use host:porta.');
      try { next.connectUrl = parseHttpUrl(connect, { httpsOnly: true, label: 'URL de conexão' }) ?? ''; next.statusEndpoint = parseHttpUrl(status, { httpsOnly: false, label: 'Endpoint de status' }) ?? ''; }
      catch (error) { return respond(i, error.message); }
      next.serverAddress = address; next.nextRR = rr;
    } else if (type === 'welcome') {
      const previous = db.setting('welcomeConfig', {});
      const title = i.fields.getTextInputValue('title').trim();
      const message = i.fields.getTextInputValue('message').trim();
      const color = i.fields.getTextInputValue('color').trim() || next.color;
      const image = i.fields.getTextInputValue('image').trim();
      const thumbnail = i.fields.getTextInputValue('thumbnail').trim();
      if (color && !/^#[0-9a-f]{6}$/i.test(color)) return respond(i, 'Cor inválida. Use #e31b23.');
      let validImage = ''; let validThumbnail = '';
      try { validImage = parseHttpUrl(image, { httpsOnly: true, label: 'Imagem' }) ?? ''; validThumbnail = parseHttpUrl(thumbnail, { httpsOnly: true, label: 'Miniatura' }) ?? ''; }
      catch (error) { return respond(i, error.message); }
      const channelId = next.channels.welcome || '';
      db.set('welcomeConfig', { ...previous, enabled: Boolean(channelId), channelId, title, message, color, image: validImage, thumbnail: validThumbnail });
    } else if (type === 'integration') {
      const endpoint = i.fields.getTextInputValue('endpoint').trim();
      const rr = i.fields.getTextInputValue('rr').trim();
      try { next.qboxBridgeUrl = parseHttpUrl(endpoint, { httpsOnly: false, label: 'Endpoint' }) ?? ''; }
      catch (error) { return respond(i, error.message); }
      next.nextRR = rr;
    } else {
      const city = i.fields.getTextInputValue('city').trim();
      const bot = i.fields.getTextInputValue('bot').trim();
      const color = i.fields.getTextInputValue('color').trim();
      const rules = i.fields.getTextInputValue('rules').trim();
      if (color && !/^#[0-9a-f]{6}$/i.test(color)) return respond(i, 'Cor inválida.');
      let validRules = '';
      try { validRules = parseHttpUrl(rules, { httpsOnly: true, label: 'Link das regras' }) ?? ''; }
      catch (error) { return respond(i, error.message); }
      if (city) next.cityName = city;
      if (bot) next.botName = bot;
      if (color) next.color = color;
      next.rulesUrl = validRules;
    }
    await save(next);
    await audit('Configurações atualizadas pelo /menu', { secao: type, responsavel: i.user.id });
    return respond(i, '✅ Configurações salvas.');
  }

  function requiredMissing() {
    const c = cfg(); const missing = [];
    for (const key of ['citizen', 'visitor', 'staffPoint', 'waitingInterview', 'director', 'coordinator', 'supervisor', 'admin', 'moderator', 'support', 'apprentice']) if (!c.roles?.[key]) missing.push(`Cargo: ${roleLabel(key)}`);
    for (const key of ['warnings', 'bans', 'punishmentResults', 'tickets', 'allowlist', 'review', 'ticketHistory', 'logs', 'moderationLogs']) if (!c.channels?.[key]) missing.push(`Canal: ${channelLabel(key)}`);
    for (const key of Object.keys(categoryInfo)) {
      const value = key === 'allowlistCategory' ? c.channels?.allowlistCategory : c.channels?.ticketCategories?.[key];
      if (!value) missing.push(`Categoria: ${categoryLabel(key)}`);
    }
    return missing;
  }
  async function confirmSetup(i) {
    const missing = requiredMissing();
    if (missing.length) return respond(i, { embeds: [embed('Configuração pendente', missing.slice(0, 25).map(value => `• ${value}`).join('\n'))] });
    const next = { ...cfg(), setupComplete: true };
    await save(next); await audit('Configuração inicial concluída', { responsavel: i.user.id });
    return respond(i, '✅ Configuração inicial validada.');
  }

  function panelHomePayload() {
    return {
      embeds: [embed('🧩 CENTRAL DE PAINÉIS', 'Gerencie os painéis publicados pelo Avenida Brasil.\n\n**＋ Criar painel** — escolha o tipo, canal e personalize a mensagem.\n**✏️ Editar painel** — selecione um painel existente e altere seu conteúdo. A mensagem original será atualizada no mesmo canal, sem criar cópia.\n**📋 Listar painéis** — consulte canal, status e identificação de cada painel.\n**🗑️ Excluir painel** — remova somente o painel escolhido, com confirmação antes da ação. Históricos e dados dos sistemas não serão apagados.')],
      components: [
        row(button('panelui:create', '＋ Criar painel', ButtonStyle.Success), button('panelui:edit', '✏️ Editar existente', ButtonStyle.Primary)),
        row(button('panelui:list', '📋 Ver painéis publicados'), button('panelui:delete', '🗑️ Excluir painel', ButtonStyle.Danger))
      ]
    };
  }
  async function listPanels(i, mode = 'list', page = 0) {
    const pageSize = 20;
    const total = Number(db.get('SELECT COUNT(*) AS total FROM panels')?.total ?? 0);
    if (!total) return respond(i, { embeds: [embed('Nenhum painel registrado', 'Crie o primeiro painel pelo botão **Criar painel**.')], components: [row(button('panelui:home', 'Voltar'))] });
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const currentPage = Math.max(0, Math.min(pages - 1, Number(page) || 0));
    const panels = db.all('SELECT * FROM panels ORDER BY id DESC LIMIT ? OFFSET ?', pageSize, currentPage * pageSize);
    const labels = panels.map(panel => {
      const panelName = panelTypes.find(item => item[0] === panel.kind)?.[1] ?? humanize(panel.kind);
      const createdAt = panel.created_at ? `<t:${Math.floor(Number(panel.created_at) / 1000)}:F>` : 'Data não registrada';
      const creator = panel.created_by ? `<@${panel.created_by}>` : 'Não registrado';
      const messageId = panel.message_id ? `\`${panel.message_id}\`` : 'Não registrado';
      const status = panel.status === 'active' ? '🟢 Publicado' : '🟠 Registro pendente';
      return `**${panelName} • Painel #${panel.id}**\nCanal: <#${panel.channel_id}> • ${status}\nMensagem: ${messageId}\nCriado por: ${creator} • ${createdAt}`;
    });
    const details = labels.join('\n\n');
    const components = [];
    if (mode === 'list') {
      if (pages > 1) components.push(row(button(`panelui:page:list:${currentPage - 1}`, '◀ Anterior').setDisabled(currentPage === 0), button(`panelui:page:list:${currentPage + 1}`, 'Próxima ▶').setDisabled(currentPage >= pages - 1)));
      components.push(row(button('panelui:home', 'Voltar')));
      return respond(i, { embeds: [embed(`PAINÉIS REGISTRADOS • ${currentPage + 1}/${pages}`, details)], components });
    }
    const select = new StringSelectMenuBuilder().setCustomId(`panelui:select:${mode}:${currentPage}`).setPlaceholder(mode === 'delete' ? 'Selecione o painel que deseja excluir…' : 'Selecione o painel que deseja editar…')
      .addOptions(panels.map(panel => ({
        label: `${panelTypes.find(item => item[0] === panel.kind)?.[1] ?? humanize(panel.kind)} • #${panel.id}`.slice(0, 100),
        value: String(panel.id),
        description: `${panel.channel_id ? 'Canal configurado' : 'Canal ausente'} • ${panel.status === 'active' ? 'Publicado' : 'Pendente'}`.slice(0, 100)
      })));
    components.push(row(select));
    if (pages > 1) components.push(row(button(`panelui:page:${mode}:${currentPage - 1}`, '◀ Anterior').setDisabled(currentPage === 0), button(`panelui:page:${mode}:${currentPage + 1}`, 'Próxima ▶').setDisabled(currentPage >= pages - 1)));
    components.push(row(button('panelui:home', 'Voltar')));
    return respond(i, { embeds: [embed(`${mode === 'edit' ? 'ESCOLHA UM PAINEL PARA EDITAR' : mode === 'delete' ? 'ESCOLHA UM PAINEL PARA EXCLUIR' : 'PAINÉIS PUBLICADOS'} • ${currentPage + 1}/${pages}`, details)], components });
  }
  async function confirmPanelDeletion(i, panelId) {
    const panel = db.get('SELECT * FROM panels WHERE id=?', panelId);
    if (!panel) return respond(i, 'Esse painel não existe mais no cadastro. Atualize a lista.');
    const panelName = panelTypes.find(item => item[0] === panel.kind)?.[1] ?? humanize(panel.kind);
    return respond(i, {
      embeds: [embed('⚠️ CONFIRMAR EXCLUSÃO DO PAINEL', `Você está prestes a excluir **${panelName} • Painel #${panel.id}**.

Canal: <#${panel.channel_id}>
Mensagem: ${panel.message_id ? `\`${panel.message_id}\`` : 'Não registrada'}

A mensagem publicada e o registro deste painel serão removidos. **Históricos de tickets, candidaturas, logs e demais dados do sistema serão preservados.**

Esta ação não pode ser desfeita.`)],
      components: [row(button(`panelui:confirmdelete:${panel.id}`, 'Sim, excluir painel', ButtonStyle.Danger), button('panelui:delete', 'Cancelar', ButtonStyle.Secondary))]
    });
  }
  async function deletePanel(i, panelId) {
    const panel = db.get('SELECT * FROM panels WHERE id=?', panelId);
    if (!panel) return respond(i, 'Esse painel já foi removido.');
    if (panel.message_id) {
      const channel = await getGuild().channels.fetch(panel.channel_id).catch(() => null);
      if (!channel?.messages?.fetch) return respond(i, 'Não consegui acessar o canal do painel. O registro foi preservado; confira as permissões do bot.');
      let message;
      try { message = await channel.messages.fetch(panel.message_id); }
      catch (error) {
        if (Number(error.code) !== 10008) return respond(i, `Não consegui localizar/acessar a mensagem com segurança. O registro foi preservado. Erro: ${String(error.message || error).slice(0, 200)}`);
      }
      if (message) {
        if (message.author?.id !== client.user.id) return respond(i, 'Por segurança, não excluí nada: a mensagem registrada não pertence a este bot. O cadastro foi preservado.');
        try { await message.delete(); }
        catch (error) { return respond(i, `Não consegui excluir a mensagem no Discord. O registro foi preservado. Erro: ${String(error.message || error).slice(0, 250)}`); }
      }
    }
    db.run('DELETE FROM panels WHERE id=?', panel.id);
    await audit('Painel excluído', { painel: panel.id, funcionalidade: panel.kind, canal: panel.channel_id, responsavel: i.user.id });
    return respond(i, { content: `🗑️ Painel **${humanize(panel.kind)} • #${panel.id}** excluído. Os históricos e dados dos sistemas foram preservados.`, components: [row(button('panelui:home', 'Voltar à central'))] });
  }

  async function createPanelTypeMenu(i) {
    const select = new StringSelectMenuBuilder().setCustomId('panelui:type').setPlaceholder('Qual painel você quer criar?')
      .addOptions(panelTypes.map(([value, label]) => ({ label, value, description: `Criar painel: ${label}`.slice(0, 100) })));
    return respond(i, { embeds: [embed('CRIAR PAINEL', '1. Escolha a funcionalidade.\n2. Escolha o canal no seletor do Discord.\n3. Personalize o texto e publique.')], components: [row(select), row(button('panelui:home', 'Voltar'))] });
  }
  async function showPanelChannelPicker(i, kind, existingId = null) {
    const picker = new ChannelSelectMenuBuilder().setCustomId(existingId ? `panelui:channel:edit:${existingId}` : `panelui:channel:create:${kind}`)
      .setPlaceholder('Marque o canal onde o painel ficará publicado').setMinValues(1).setMaxValues(1)
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    const panelName = panelTypes.find(item => item[0] === kind)?.[1] ?? humanize(kind);
    return respond(i, { embeds: [embed(existingId ? `MOVER / EDITAR • ${panelName}` : `CANAL DO PAINEL • ${panelName}`, 'Agora escolha o canal diretamente na lista do Discord. Não é necessário copiar ID.')], components: [row(picker), row(button('panelui:home', 'Cancelar'))] });
  }
  async function panelModal(i, kind, channelId, existing = null) {
    const spec = existing ? JSON.parse(existing.spec || '{}') : {};
    const customId = existing ? `panelui:saveedit:${existing.id}:${channelId}` : `panelui:savecreate:${kind}:${channelId}`;
    return i.showModal(new ModalBuilder().setCustomId(customId).setTitle(existing ? `Editar painel #${existing.id}` : `Criar ${humanize(kind)}`)
      .addComponents(
        row(textInput('title', 'Título (opcional)', spec.title || '', { required: false, max: 256 })),
        row(textInput('description', 'Descrição (opcional)', spec.text || '', { required: false, max: 1000, paragraph: true })),
        row(textInput('color', 'Cor hexadecimal (opcional)', spec.color || cfg().color, { required: false, max: 7 })),
        row(textInput('footer', 'Rodapé (opcional)', spec.footer || '', { required: false, max: 200 })),
        row(textInput('link', 'Link do botão (HTTPS opcional)', spec.link || '', { required: false, max: 500 }))));
  }
  async function savePanel(i, kind, channelId, existing = null) {
    if (!idPattern.test(channelId)) return respond(i, 'Canal inválido. Volte e selecione novamente pelo menu.');
    const target = await getGuild().channels.fetch(channelId).catch(() => null);
    if (!isSendableTextChannel(target)) return respond(i, 'O canal escolhido não permite publicar mensagens. Nenhuma alteração foi feita.');
    const color = i.fields.getTextInputValue('color').trim();
    const link = i.fields.getTextInputValue('link').trim();
    if (color && !/^#[0-9a-f]{6}$/i.test(color)) return respond(i, 'Cor inválida. Use o formato #e31b23.');
    try { if (link) parseHttpUrl(link, { httpsOnly: true, label: 'Link do botão' }); }
    catch (error) { return respond(i, error.message); }
    const spec = { ...(existing ? JSON.parse(existing.spec || '{}') : {}),
      title: i.fields.getTextInputValue('title').trim(),
      text: i.fields.getTextInputValue('description').trim(),
      footer: i.fields.getTextInputValue('footer').trim()
    };
    if (color) spec.color = color; else delete spec.color;
    if (link) spec.link = link; else delete spec.link;
    let panelId;
    if (existing) {
      // Edição real: atualiza a mensagem já publicada e mantém o mesmo registro.
      // Não publica uma cópia, não apaga a mensagem e não remove o painel do banco.
      if (String(channelId) !== String(existing.channel_id)) return respond(i, 'Para preservar o painel atual, a edição de conteúdo mantém o canal original. Nenhuma alteração foi feita.');
      const message = await target.messages.fetch(existing.message_id).catch(() => null);
      if (!message || message.author?.id !== client.user.id) return respond(i, 'Não encontrei a mensagem original deste painel ou ela não pertence ao bot. O registro foi preservado e nenhuma mensagem nova foi criada.');
      await updatePanel(existing, spec);
      db.run('UPDATE panels SET spec=?,status=? WHERE id=?', JSON.stringify(spec), 'active', existing.id);
      panelId = existing.id;
    } else {
      panelId = await publishPanel(kind, channelId, false, spec);
    }
    const configKey = panelTypes.find(item => item[0] === kind)?.[2];
    if (configKey) {
      const next = structuredClone(cfg());
      next.channels[configKey] = channelId;
      await save(next);
      await onConfigChanged?.({ type: 'channel', key: configKey, id: channelId });
    }
    const panel = db.get('SELECT * FROM panels WHERE id=?', panelId);
    if (panel) {
      const columns = new Set(db.all('PRAGMA table_info(panels)').map(column => column.name));
      if (columns.has('created_by')) db.run('UPDATE panels SET created_by=COALESCE(created_by,?),created_at=COALESCE(created_at,?),status=? WHERE id=?', i.user.id, Date.now(), 'active', panelId);
    }
    await audit(existing ? 'Painel atualizado' : 'Painel criado', { painel: panelId, funcionalidade: kind, canal: channelId, responsavel: i.user.id });
    return respond(i, `✅ Painel **${humanize(kind)}** ${existing ? 'atualizado' : 'publicado'} em <#${channelId}>. Registro: #${panelId}.`);
  }
  async function handle(i) {
    if (!i.inGuild?.() || i.guildId !== getGuild()?.id) return false;
    if (i.isChatInputCommand() && ['menu', 'painel'].includes(i.commandName)) {
      if (!allowed(i)) return respond(i, 'Sem permissão para administrar esta área.');
      if (i.commandName === 'menu') return menuHome(i);
      return respond(i, panelHomePayload());
    }
    if (i.customId?.startsWith('menu:')) {
      if (!allowed(i)) return respond(i, 'Sem permissão para alterar configurações.');
      const parts = i.customId.split(':');
      const action = parts[1];
      if (action === 'home') return menuHome(i);
      if (action === 'group') {
        if (['roles', 'channels', 'categories'].includes(parts[2])) return showFieldGroup(i, parts[2], 0);
        return showSettingModal(i, parts[2]);
      }
      if (action === 'page') return showFieldGroup(i, parts[2], Number(parts[3]));
      if (action === 'back') return showFieldGroup(i, parts[2], 0);
      if (action === 'pick' && i.isStringSelectMenu()) {
        const group = parts[2]; const key = i.values[0];
        return showDiscordPicker(i, group === 'roles' ? 'role' : group === 'categories' ? 'category' : 'channel', key);
      }
      if (action === 'selectchannel' && i.isChannelSelectMenu()) {
        const type = parts[2]; const key = parts[3];
        return saveSelected(i, type, key, i.values[0]);
      }
      if (action === 'selectrole' && i.isRoleSelectMenu()) return saveSelected(i, 'role', parts[2], i.values[0]);
      if (action === 'clear') return saveSelected(i, parts[2], parts[3], '');
      if (action === 'save' && i.isModalSubmit()) return saveSetting(i, parts[2]);
      if (action === 'finish') return confirmSetup(i);
    }
    if (i.customId?.startsWith('panelui:')) {
      if (!allowed(i)) return respond(i, 'Sem permissão para administrar painéis.');
      const parts = i.customId.split(':'); const action = parts[1];
      if (action === 'home') return respond(i, panelHomePayload());
      if (action === 'create') return createPanelTypeMenu(i);
      if (action === 'edit' || action === 'list' || action === 'delete') return listPanels(i, action, 0);
      if (action === 'page') return listPanels(i, parts[2], Number(parts[3]));
      if (action === 'type' && i.isStringSelectMenu()) return showPanelChannelPicker(i, i.values[0]);
      if (action === 'channel' && i.isChannelSelectMenu()) {
        const mode = parts[2]; const selectedChannelId = i.values[0];
        if (mode === 'create') return panelModal(i, parts[3], selectedChannelId);
        if (mode === 'edit') {
          const panel = db.get('SELECT * FROM panels WHERE id=?', Number(parts[3]));
          return panel ? panelModal(i, panel.kind, selectedChannelId, panel) : respond(i, 'Painel não encontrado. Atualize a lista.');
        }
      }
      if (action === 'select' && i.isStringSelectMenu()) {
        const id = Number(i.values[0]); const mode = parts[2];
        const panel = db.get('SELECT * FROM panels WHERE id=?', id);
        if (!panel) return respond(i, 'Painel não encontrado. Atualize a lista.');
        if (mode === 'edit') return panelModal(i, panel.kind, panel.channel_id, panel);
        if (mode === 'delete') return confirmPanelDeletion(i, id);
      }
      if (action === 'confirmdelete') return deletePanel(i, Number(parts[2]));
      if (action === 'savecreate' && i.isModalSubmit()) return savePanel(i, parts[2], parts[3]);
      if (action === 'saveedit' && i.isModalSubmit()) {
        const panel = db.get('SELECT * FROM panels WHERE id=?', Number(parts[2]));
        return panel ? savePanel(i, panel.kind, parts[3], panel) : respond(i, 'Painel não encontrado.');
      }
    }
    return false;
  }
  return { handle, requiredMissing, isSetupComplete: setupComplete };
}
