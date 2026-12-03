// Slash commands kept operational; panel CRUD and ID configuration live in /painel and /menu.
import { SlashCommandBuilder, ChannelType } from 'discord.js';

const command = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);
const text = (name, description, required = false, max = 1000) =>
  o => o.setName(name).setDescription(description).setRequired(required).setMaxLength(max);

export const commands = [
  command('painel', 'Gerencia a criação, edição, exclusão e listagem dos painéis.'),
  command('menu', 'Configura cargos, canais, categorias e integrações do bot.'),
  command('configurar', 'Atualiza identidade, conexão FiveM, imagens e prazos do servidor.')
    .addStringOption(text('nome-cidade', 'Nome exibido da cidade', false, 100))
    .addStringOption(text('ip', 'IP/domínio e porta; use limpar para remover', false, 150))
    .addStringOption(text('conectar', 'Link HTTPS cfx.re/join; use limpar para remover', false, 500))
    .addStringOption(text('consulta', 'URL HTTP(S) para status; use limpar para remover', false, 500))
    .addIntegerOption(o => o.setName('nova-tentativa-minutos').setDescription('Prazo após reprovação').setMinValue(0).setMaxValue(43200))
    .addStringOption(text('proximo-rr', 'Próximo RR ou observação; use limpar para remover', false, 200))
    .addAttachmentOption(o => o.setName('logo').setDescription('Logo padrão até 5 MB'))
    .addAttachmentOption(o => o.setName('banner').setDescription('Banner da allowlist até 5 MB'))
    .addAttachmentOption(o => o.setName('banner-servidor').setDescription('Banner do painel de conexão até 5 MB')),
  command('diagnostico', 'Mostra somente configurações ausentes ou problemas reais.'),
  command('backup', 'Gera um backup local dos dados persistentes.'),
  command('aguardar-avaliacao', 'Consulta a situação da sua inscrição de allowlist.'),
  command('aprovar', 'Conclui a aprovação final de uma inscrição após a entrevista.')
    .addUserOption(o => o.setName('usuario').setDescription('Jogador aprovado na primeira etapa').setRequired(true))
    .addStringOption(text('observacao', 'Observação da aprovação final', false, 1000)),
  command('reprovar', 'Reprova uma inscrição após a avaliação da equipe.')
    .addUserOption(o => o.setName('usuario').setDescription('Jogador avaliado').setRequired(true))
    .addStringOption(text('motivo', 'Motivo da reprovação', true, 1000)),
  command('alinhamento', 'Inicia um alinhamento e suspende a autorização de entrada no FiveM.')
    .addUserOption(o => o.setName('cidadao').setDescription('Cidadão intimado').setRequired(true))
    .addStringOption(text('id-fivem', 'ID do jogador no FiveM', true, 32))
    .addStringOption(text('motivo', 'Motivo do alinhamento', true, 1000)),
  command('retiraralinhamento', 'Encerra o alinhamento e restaura a autorização no FiveM.')
    .addUserOption(o => o.setName('cidadao').setDescription('Cidadão liberado').setRequired(true))
    .addStringOption(text('observacao', 'Observação da liberação', false, 500)),
  command('adv', 'Registra advertência e permite selecionar o cargo a atribuir.')
    .addUserOption(o => o.setName('usuario').setDescription('Membro advertido').setRequired(true))
    .addStringOption(text('id-fivem', 'ID do jogador no FiveM', true, 32))
    .addStringOption(text('motivo', 'Motivo da advertência', true, 1000))
    .addStringOption(text('tempo', 'Duração ou prazo', true, 100)),
  command('ban', 'Registra banimento no Discord; não executa banimento no FiveM.')
    .addUserOption(o => o.setName('usuario').setDescription('Membro registrado').setRequired(true))
    .addStringOption(text('id-fivem', 'ID do jogador no FiveM', true, 32))
    .addStringOption(text('motivo', 'Motivo do registro', true, 1000)),
  command('resultss', 'Registra resultado administrativo e permite selecionar um cargo.')
    .addUserOption(o => o.setName('usuario').setDescription('Membro relacionado').setRequired(true))
    .addStringOption(text('id-fivem', 'ID do jogador no FiveM', true, 32))
    .addStringOption(text('situacao', 'Situação ou resultado', true, 500)),
  command('feedback', 'Registra uma avaliação de colaborador.')
    .addUserOption(o => o.setName('staff').setDescription('Colaborador avaliado').setRequired(true))
    .addIntegerOption(o => o.setName('nota').setDescription('Nota de 1 a 5').setRequired(true).setMinValue(1).setMaxValue(5))
    .addStringOption(text('comentario', 'Comentário opcional', false, 1000)),
  command('ver-feedback', 'Consulta média e histórico de avaliações de um colaborador.')
    .addUserOption(o => o.setName('staff').setDescription('Colaborador avaliado').setRequired(true)),
  command('embed', 'Cria e envia um embed personalizado com validação.')
    .addStringOption(text('titulo', 'Título do embed', true, 256))
    .addStringOption(text('descricao', 'Descrição do embed', true, 4000))
    .addChannelOption(o => o.setName('canal').setDescription('Canal de destino').addChannelTypes(ChannelType.GuildText))
    .addStringOption(text('cor', 'Cor hexadecimal, exemplo #e31b23', false, 7))
    .addStringOption(text('imagem', 'URL HTTPS da imagem', false, 500))
    .addStringOption(text('miniatura', 'URL HTTPS da miniatura', false, 500))
    .addStringOption(text('autor', 'Nome do autor', false, 256))
    .addStringOption(text('rodape', 'Rodapé', false, 2048)),
  command('dm', 'Envia uma mensagem privada a um membro autorizado.')
    .addUserOption(o => o.setName('usuario').setDescription('Destinatário').setRequired(true))
    .addStringOption(text('mensagem', 'Mensagem a enviar', true, 1900)),
  command('say', 'Envia uma mensagem em um canal do Discord.')
    .addChannelOption(o => o.setName('canal').setDescription('Canal de destino').setRequired(true).addChannelTypes(ChannelType.GuildText))
    .addStringOption(text('mensagem', 'Mensagem a enviar', true, 1900)),
  command('lembrete', 'Agenda um lembrete persistente.')
    .addStringOption(text('mensagem', 'Conteúdo do lembrete', true, 1500))
    .addStringOption(text('data-hora', 'Ex.: 2026-12-01 20:30 ou ISO com fuso', true, 40))
    .addUserOption(o => o.setName('usuario').setDescription('Destinatário por DM'))
    .addChannelOption(o => o.setName('canal').setDescription('Canal para publicar').addChannelTypes(ChannelType.GuildText)),
  command('lembretes', 'Lista os lembretes ativos que você criou.'),
  command('cancelar-lembrete', 'Cancela um lembrete que você criou ou administra.')
    .addIntegerOption(o => o.setName('id').setDescription('Número do lembrete').setRequired(true).setMinValue(1)),
  command('relatorio-ponto', 'Consulta relatório de horas e ranking da staff.')
    .addStringOption(o => o.setName('periodo').setDescription('Período').setRequired(true)
      .addChoices({name:'Hoje',value:'hoje'},{name:'Semana',value:'semana'},{name:'Mês',value:'mes'},{name:'Tudo',value:'tudo'}))
    .addUserOption(o => o.setName('usuario').setDescription('Filtrar por membro')),
  command('relatorio-tickets', 'Consulta volume, tempo médio e ranking de atendimentos.')
    .addStringOption(o => o.setName('periodo').setDescription('Período').setRequired(true)
      .addChoices({name:'Hoje',value:'hoje'},{name:'Semana',value:'semana'},{name:'Mês',value:'mes'},{name:'Tudo',value:'tudo'})),
  command('sugestao', 'Publica uma sugestão para votação da comunidade.')
    .addStringOption(text('texto', 'Descreva sua sugestão', true, 1800)),
].map(item => item.toJSON());
