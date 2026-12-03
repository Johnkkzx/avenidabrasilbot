import {ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder,StringSelectMenuBuilder,AttachmentBuilder} from 'discord.js';
// Node.js ES modules — Discord embeds, buttons and panel presentation.
import fs from 'node:fs';
import path from 'node:path';
import {commands} from './commands.mjs';
import {safeHttpUrl} from './url-utils.mjs';
export const types={suporte:'🎧 Suporte',financeiro:'💰 Financeiro',recurso_banimento:'⚖️ Recorrer banimento',denuncia:'🚨 Denúncias',denuncia_staff:'🛡️ Denúncias Staff',parceria:'🤝 Parcerias',comunidade:'🏘️ Assumir comunidade'};
export const btn=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
export const row=(...items)=>new ActionRowBuilder().addComponents(...items);
export const base=(cfg,title,description)=>new EmbedBuilder().setColor(cfg.color).setTitle(title).setDescription(description).setFooter({text:cfg.botName});
export function allowlistRecord(cfg,title,details,player,evaluator) {
  return new EmbedBuilder().setColor(cfg.color).setTitle(title).setFooter({text:cfg.botName})
    .addFields({name:'📝 Candidatura',value:'#'+details.candidatura},
      {name:'👤 Jogador',value:player,inline:true},
      {name:'🛡️ Avaliador',value:evaluator,inline:true},
      {name:'📋 Motivo',value:String(details.motivo||'Não informado').slice(0,1024)});
}
export function panelPayload(kind,cfg,spec={},connection=null) {
  let title,description;
  let components=[];
  if(kind==='allowlist') {
    title='🛂 Allowlist • '+cfg.cityName;
    description='**Sua história começa aqui.**\n\nLeia as regras e responda com atenção.\n\n**38 perguntas • 2 minutos por resposta**\nHistória do personagem: mínimo de **5 linhas ou 350 caracteres**.\n\nClique abaixo para iniciar sua candidatura privada.';
    components=[row(btn('al:start','📝 Fazer allowlist',ButtonStyle.Primary))];
  } else if(kind==='passaporte') {
    title='🪪 Passaporte • '+cfg.botName;
    description='**Solicite sua liberação na cidade.**\n\nClique no botão abaixo e informe seu **nome in-game** e o **token de liberação exibido no jogo**.\n\nOs dados serão enviados de forma privada à Direção e Administração. A liberação no servidor é feita manualmente pela equipe.\n\nNão envie senha ou token de bot do Discord.';
    components=[row(btn('passport:start','🪪 Solicitar liberação',ButtonStyle.Primary))];
  } else if(kind==='ticket') {
    title='🛠️ Atendimento Avenida Brasil';
    description='Está com alguma dúvida ou precisa falar com a equipe?\n\nSelecione uma das **seis categorias** abaixo. Você pode ter **um ticket aberto por vez**.\n\nSomente você e a equipe autorizada para aquela categoria terão acesso ao atendimento.';
    components=[row(new StringSelectMenuBuilder().setCustomId('ticket:type').setPlaceholder('Escolha o tipo de atendimento…')
      .addOptions(['suporte','financeiro','recurso_banimento','denuncia','denuncia_staff','parceria'].map(value=>({label:types[value],value}))))];
  } else if(kind==='booster') {
    title='🚀 Benefícios para quem dá Boost';
    description='Apoiando o servidor com um **Boost no Discord**, você ajuda a fortalecer nossa comunidade!\n\n'+
      '**🎁 Benefícios do Boost**\n💸 **R$ 500 no jogo a cada 10 minutos**, enquanto o benefício estiver ativo.\n🎒 **+10 kg na mochila**, para carregar mais itens durante o RP.\n\n'+
      '**📋 Como resgatar?**\nApós dar Boost, abra um ticket de **Suporte** e envie um print comprovando o impulso. Nossa equipe verificará sua solicitação e orientará a liberação dos benefícios.\n\n'+
      '❤️ Obrigado por fortalecer o **'+cfg.botName+'**!';
    components=[row(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('🎧 Resgatar pelo Suporte')
      .setURL('https://discord.com/channels/'+cfg.guildId+'/'+cfg.channels.tickets))];
  } else if(kind==='criadores') {
    title='🎥 Sua visão. Nossas histórias.';
    description='**PROGRAMA DE CRIADORES • AVENIDA BRASIL**\n\n'+
      'Transforme suas vivências na cidade em lives, vídeos e clipes. Procuramos pessoas que contem boas histórias e contribuam para uma comunidade que respeita o RP.\n\n'+
      '**🎯 O que esperamos de você**\n'+
      '• Respeitar as regras e manter uma conduta responsável.\n'+
      '• Publicar conteúdo autoral da cidade com regularidade.\n'+
      '• Identificar o Avenida Brasil nas publicações e divulgar o convite oficial disponibilizado pela equipe.\n'+
      '• Separar informações de fora do jogo das ações do personagem.\n'+
      '• Cuidar da privacidade dos jogadores e não expor denúncias ou atendimentos privados.\n\n'+
      '**🤝 Faça parte do programa**\n'+
      'Apresente seus canais, o tipo de conteúdo que produz e sua proposta. A equipe avaliará a qualidade das publicações, a constância e sua postura na comunidade.\n\n'+
      'A identificação como **Criador de conteúdo** e as condições da parceria serão definidas pela equipe após a aprovação.\n\n'+
      '**📩 Como participar**\nClique abaixo para abrir uma candidatura de **Parceria**. Envie seus links e conte como quer representar a cidade.\n\n'+
      '*Toda boa história merece ser contada. A próxima pode ser a sua.*';
    components=[row(btn('ticket:apply:parceria','🎥 Quero ser criador',ButtonStyle.Primary))];
  } else if(kind==='parcerias') {
    title='🤝 Conecte seu projeto ao Avenida Brasil';
    description='**BOAS PARCERIAS COMEÇAM COM UMA BOA PROPOSTA.**\n\n'+
      'Tem uma comunidade, marca, canal ou projeto que combina com a nossa cidade? Apresente sua ideia e vamos avaliar como podemos crescer juntos.\n\n'+
      '**📋 O que enviar**\n'+
      '• Nome e apresentação do seu projeto.\n'+
      '• Links oficiais e informações sobre seu público.\n'+
      '• Proposta de colaboração e o que cada parte oferece.\n\n'+
      '**🎯 O que levamos em conta**\n'+
      'Organização, respeito às regras, qualidade do projeto e afinidade com a comunidade. Todas as propostas passam pela análise da equipe; o envio não garante aprovação.\n\n'+
      '**📩 Vamos conversar?**\nClique abaixo para abrir um ticket privado de **Parceria**. Aguarde o retorno da equipe antes de publicar divulgações ou anunciar uma parceria oficial.\n\n'+
      '*Ideias diferentes, um objetivo em comum: construir uma comunidade cada vez melhor.*';
    components=[row(btn('ticket:apply:parceria','🤝 Enviar proposta',ButtonStyle.Primary))];
  } else if(kind==='loja') {
    title='🛍️ Loja • Avenida Brasil';
    description='**🚧 ESTAMOS EM MANUTENÇÃO**\n\n'+
      'Estamos preparando a loja da cidade. Durante esse período, o catálogo e as compras estão indisponíveis.\n\n'+
      '**📢 Acompanhe as novidades**\nA abertura da loja será anunciada nos canais oficiais do Avenida Brasil.\n\n'+
      '**💬 Precisa de ajuda com uma compra anterior?**\nAbra um ticket na opção **Financeiro** para conversar de forma privada com a equipe responsável.\n\n'+
      '*Obrigado pela compreensão. Em breve teremos novidades!*';
    components=[row(btn('store:maintenance','🚧 Loja em manutenção').setDisabled(true),
      btn('ticket:apply:financeiro','💰 Atendimento financeiro'))];
  } else if(kind==='invite') {
    title='📨 Convite oficial • Avenida Brasil';
    description='Entre na comunidade oficial da **Avenida Brasil RP** e acompanhe as novidades, regras e liberações da cidade.';
    components=[row(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('🔗 Entrar no Discord').setURL('https://discord.gg/avbrasilrp'))];
  } else if(kind==='social') {
    title='📱 Redes sociais • Avenida Brasil';
    description='Acompanhe os canais oficiais da Avenida Brasil RP. Novidades, eventos, conteúdos e avisos serão divulgados por aqui.';
    components=[row(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('💬 Discord oficial').setURL('https://discord.gg/avbrasilrp'))];
  } else if(kind==='proposal') {
    title='📜 Proposta do servidor • Avenida Brasil';
    description='A **Avenida Brasil RP** valoriza imersão, interpretação e histórias com consequências. Cada personagem possui sua própria trajetória, relações, escolhas e responsabilidades.\n\nOs sistemas existem para complementar o RP, não para substituir a interpretação. O crime faz parte da cidade, mas não se resume a confrontos: existem negócios, conflitos, investigações e consequências.\n\nNovos jogadores são bem-vindos, desde que estejam dispostos a aprender, respeitar as regras e evoluir junto com a comunidade.';
  } else if(kind==='hierarchy') {
    title='🏛️ Hierarquia da Staff • Avenida Brasil';
    description='A hierarquia é sincronizada automaticamente com os cargos configurados no Discord, da Direção ao Aprendiz. Cargos sem ID configurado serão destacados para a Administração.';
  } else if(kind==='suggestions') {
    title='💡 Sugestões • Avenida Brasil';
    description='Envie uma ideia para melhorar a cidade, acompanhe a votação da comunidade e participe da discussão. A Administração poderá aprovar ou reprovar cada proposta.';
    components=[row(btn('suggestion:create','💡 Enviar sugestão',ButtonStyle.Primary))];
  } else if(kind==='comandos') {
    title='📌 Guia de comandos • Avenida Brasil';
    const access={alinhamento:'Staff autorizada',retiraralinhamento:'Staff autorizada',painel:'Direção, Coordenação, Supervisão, Administração e Moderação',configurar:'Gestão',
      'aguardar-avaliacao':'Todos; consulta a própria candidatura',aprovar:'Gestão',
      reprovar:'Gestão',diagnostico:'Gestão',backup:'Gestão',embed:'Gestão',adv:'Cargo Todos podem bater ponto ou Administrador',ban:'Cargo Todos podem bater ponto ou Administrador',resultss:'Cargo Todos podem bater ponto ou Administrador',feedback:'Staff',dm:'Gestão',say:'Gestão',lembrete:'Staff',lembretes:'Autor do lembrete','cancelar-lembrete':'Autor ou gestão',sugestao:'Todos','ver-feedback':'Próprias avaliações ou gestão','relatorio-ponto':'Gestão','relatorio-tickets':'Gestão',};
    description='**Consulte os comandos e as permissões da equipe.**\n\n'+commands.map(c=>
      '**/'+c.name+'**'+(c.options?.filter(o=>o.required).length?' `'+c.options.filter(o=>o.required).map(o=>o.name+':…').join(' ')+'`':'')+
      '\n'+c.description+'\n👤 '+(access[c.name]??'Permissão configurada no bot')).join('\n\n')+
      '\n\n**🖱️ Ações pelos botões**\n'+
      '• Tickets: assumir atendimento, notificar jogador, confirmar encerramento e avaliar por DM.\n'+
      '• Allowlist: assumir avaliação, consultar respostas, aprovar ou reprovar.\n'+
      '• Passaporte: confirmar liberação manual no jogo ou recusar solicitação.\n\n'+
      '**✏️ Editar um painel**\nUse **/painel** e os botões de criar, editar, excluir ou listar. A mesma mensagem será atualizada.\n\n'+
      '*O dono do servidor também possui acesso administrativo. Os comandos respeitam os cargos configurados no bot.*';
  } else if(kind==='regras') {
    title='REGRAS | '+cfg.botName.toUpperCase();
    description='Para acessar as regras da cidade, clique no botão abaixo. Leia o regulamento antes de iniciar sua história e consulte-o sempre que precisar.\n\n*Equipe Administrativa • '+cfg.botName+'*';
    const rulesUrl=safeHttpUrl(cfg.rulesUrl, true);
    const panelRulesUrl=safeHttpUrl(spec.link, true);
    // Um painel de regras deve ter apenas um botão de acesso. Se o link foi
    // informado na edição do próprio painel, ele substitui o rulesUrl global.
    const effectiveRulesUrl=panelRulesUrl||rulesUrl;
    const rulesButton=effectiveRulesUrl
      ?new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('📘 Livro de Regras').setURL(effectiveRulesUrl)
      :btn('rules:unconfigured','📘 Livro de Regras').setDisabled(true);
    components=[row(rulesButton)];
  } else if(kind==='conexao') {
    title=cfg.cityName;
    description='Prepare seu passaporte para entrar na cidade.';
    const connectUrl=safeHttpUrl(cfg.connectUrl, true);
    const connect=connectUrl
      ?new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('🔗 Conectar').setURL(connectUrl)
      :btn('connection:disabled','🔗 Conectar').setDisabled(true);
    components=[row(connect)];
  } else {
    title='Comunicado • '+cfg.cityName;
    description='Edite este painel pelo comando /painel.';
  }
  const embed=base(cfg,spec.title||title,spec.text||description);
  if(spec.color) embed.setColor(spec.color);
  if(spec.footer) embed.setFooter({text:spec.footer});
  if(kind==='conexao') embed.addFields(
    {name:'Status',value:!cfg.serverAddress?'🟠 EM PREPARAÇÃO':connection?.online?'🟢 ONLINE':connection?.checked?'🔴 INDISPONÍVEL':'⚪ SEM CONSULTA',inline:true},
    {name:'Jogadores',value:connection?.online?`${connection.players} / ${connection.max??'—'}`:'— / —',inline:true},
    {name:'Ping',value:connection?.online?`${connection.ping??'—'} ms`:'—',inline:true},
    {name:'Próximo RR',value:cfg.nextRR||'Não configurado',inline:true},
    {name:'IP FiveM',value:cfg.serverAddress?'`connect '+cfg.serverAddress.replace(/`/g,'')+'`':'Aguardando configuração'});
  const files=[];
  const artwork=kind==='allowlist'?'assets/allowlist.png':null;
  const thumbnail=['conexao','regras','passaporte','booster','criadores','parcerias','loja','comandos'].includes(kind)?'assets/load.gif':null;
  const imagePath=Object.hasOwn(spec,'imagePath')?spec.imagePath:(kind==='conexao'&&cfg.serverBanner?cfg.serverBanner:artwork);
  const thumbPath=Object.hasOwn(spec,'thumbPath')?spec.thumbPath:thumbnail;
  if(imagePath&&fs.existsSync(imagePath)) {files.push(new AttachmentBuilder(imagePath,{name:'painel'+path.extname(imagePath)}));embed.setImage('attachment://painel'+path.extname(imagePath));}
  if(thumbPath&&fs.existsSync(thumbPath)) {files.push(new AttachmentBuilder(thumbPath,{name:'canto'+path.extname(thumbPath)}));embed.setThumbnail('attachment://canto'+path.extname(thumbPath));}
  const customLink=kind==='regras'?null:safeHttpUrl(spec.link, true);
  if(customLink) components.push(row(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(spec.button||'Abrir').setURL(customLink)));
  if(Array.isArray(spec.buttons)&&spec.buttons.length) {
    const validButtons=spec.buttons.slice(0,5).map(b=>({button:b,url:safeHttpUrl(b?.link,true)})).filter(item=>item.url);
    if(validButtons.length) components.push(row(...validButtons.map(({button:b,url})=>new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(String(b.label||'Abrir').slice(0,80)).setURL(url))));
  }
  return {embeds:[embed],components,files,allowedMentions:{parse:[]}};
}
