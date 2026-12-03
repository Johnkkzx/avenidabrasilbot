// Node.js ES modules — Discord workflows, allowlist, tickets and automatic panels.
import {startGameBridge,releaseGameToken} from './game-bridge.mjs';
import {
  Client,GatewayIntentBits as I,Events,ChannelType,PermissionFlagsBits as P,
  MessageFlags,ModalBuilder,TextInputBuilder,TextInputStyle,AttachmentBuilder,ButtonStyle
} from 'discord.js';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Store} from './store.mjs';
import {KeyLock,WorkQueue,mayClose,mayReview,isDelegatedCustomId,memberRoleIds,isSendableTextChannel} from './core.mjs';
import {questions,validateAnswer,normalizeAnswer} from './questions.mjs';
import {base,row,btn,panelPayload,types,allowlistRecord} from './ui.mjs';
import {commands} from './commands.mjs';
import {installExtendedFeatures} from './extended.mjs';
import {buildRuntimeConfig} from './configuration.mjs';
import {startRenameWebhook} from './rename-webhook.mjs';
import {installAdminInterfaces} from './admin-ui.mjs';
import {parseHttpUrl} from './url-utils.mjs';
import {managementRoleIds,staffPointRoleIds,ticketCategoryId,ticketStaffRoleIds,isRestrictedTicketHistory,generalLogRoleIds} from './ticket-policy.mjs';

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'));
fs.mkdirSync('data',{recursive:true});
const defaults=JSON.parse(fs.readFileSync('config.json','utf8'));
const db=new Store('data/avenida.sqlite');
// Converte linhas JSON antigas do arquivo de erro para um formato humano sem descartar conteúdo.
try {
  if(fs.existsSync('data/errors.log')) {
    const lines=fs.readFileSync('data/errors.log','utf8').split(/\r?\n/).filter(Boolean);
    if(lines.some(line=>line.trim().startsWith('{'))) {
      const formatted=lines.map(line=>{
        try { const item=JSON.parse(line); if(item&&typeof item==='object')return `[${item.at?new Date(item.at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'Registro antigo'}] FALHA • ${item.context??'Sistema'}\nCódigo: ${item.code??'Erro'}\nDetalhe: ${item.message??'Sem detalhe'}\n${'─'.repeat(58)}`; }
        catch {}
        return line;
      }).join('\n')+'\n';
      fs.writeFileSync('data/errors.log',formatted);
    }
  }
} catch(error) { console.error('[Logs] Não foi possível formatar o arquivo de erros antigo: '+(error.code??error.name)); }
db.db.exec(`CREATE TABLE IF NOT EXISTS alignments(
  id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,game_id TEXT NOT NULL,reason TEXT NOT NULL,
  created_by TEXT NOT NULL,created_at INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',
  released_by TEXT,released_at INTEGER,release_note TEXT
); CREATE INDEX IF NOT EXISTS alignments_user_status ON alignments(user_id,status,created_at);`);
let savedConfig=db.setting('config',{});
// One-time migration: clear stale hard-coded IDs from previous deployments while preserving
// non-ID preferences and all operational history. Only explicitly supplied starter IDs remain.
if (!db.setting('initialIdCleanupV1', false)) {
  savedConfig = { ...savedConfig, roles: structuredClone(defaults.roles), channels: structuredClone(defaults.channels), setupComplete: false };
  db.set('config', savedConfig);
  db.set('initialIdCleanupV1', true);
  db.audit('Migração inicial de IDs', { preserved: ['roles.citizen','roles.visitor','roles.staffPoint','channels.warnings','channels.bans','channels.punishmentResults'] });
}
let cfg=buildRuntimeConfig(defaults,savedConfig,{}, {}, []);

const token=process.env.DISCORD_TOKEN,guildId=process.env.GUILD_ID;
const diagnosticMode=process.argv.includes('--diagnostico');
cfg.guildId=guildId;
if(!token||token.includes('COLE_')||!/^\d{17,20}$/.test(guildId??'')) {
  console.error('Preencha .env com o token do NOVO bot Avenida Brasil e o ID do servidor.');process.exit(78);
}
const pidFile='data/bot.pid';
if(!diagnosticMode){
  try {
    const previous=Number(fs.readFileSync(pidFile,'utf8'));
    if(previous&&previous!==process.pid) {
      try {process.kill(previous,0);console.error('Já existe uma instância do bot. Encerre-a antes de iniciar outra.');process.exit(78);}
      catch(error) {if(error.code==='EPERM'){console.error('Já existe uma instância do bot.');process.exit(78);}}
    }
  }catch(error){if(error.code!=='ENOENT')throw error;}
  fs.writeFileSync(pidFile,String(process.pid));
  process.on('exit',()=>{try{if(fs.readFileSync(pidFile,'utf8')===String(process.pid))fs.unlinkSync(pidFile);}catch{}});
}
const intents=[I.Guilds,I.GuildMembers,I.GuildMessages,I.MessageContent];
// GuildPresences é privilegiado e só é solicitado quando habilitado no Developer Portal.
if(process.env.ENABLE_PRESENCE_INTENT==='true')intents.push(I.GuildPresences);
const client=new Client({intents,
  allowedMentions:{parse:[]},rest:{timeout:20000,retries:3}});
const locks=new KeyLock(),heavy=new WorkQueue(2,500);
const sessions=new Map();
let guild,shuttingDown=false,healthy=false;
let connection=null;
function errorLog(error,context) {
  // Log legível, com segredos mascarados e detalhe técnico útil para diagnóstico.
  const now=new Date().toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'medium',timeZone:'America/Sao_Paulo'});
  const secrets=[token,process.env.GAME_BRIDGE_KEY,process.env.RENAME_WEBHOOK_TOKEN].filter(value=>typeof value==='string'&&value.length>=8);
  const redact=value=>secrets.reduce((text,secret)=>text.replaceAll(secret,'[SEGREDO]'),String(value??''));
  const safeContext=redact(context).replace(/[\r\n]+/g,' ').slice(0,180);
  const code=redact(error?.code??error?.name??'Erro');
  const message=redact(error?.message??error).replace(/[\r\n]+/g,' ').slice(0,1200);
  const block=[`[${now}] FALHA • ${safeContext}`,`Código: ${code}`,`Detalhe: ${message}`,'─'.repeat(58),''].join('\n');
  fs.appendFileSync('data/errors.log',block);
  console.error(`[Avenida Brasil] ❌ ${safeContext} • ${code}: ${message}`);
}
const ids=member=>memberRoleIds(member);
const memberId=member=>member?.id??member?.user?.id;
const hasAnyRole=(member,roleIds)=>roleIds.filter(Boolean).some(id=>ids(member).includes(id));
const director=member=>memberId(member)===guild.ownerId||hasAnyRole(member,managementRoleIds(cfg.roles));
const reviewer=member=>memberId(member)===guild.ownerId||mayReview(ids(member),cfg.roles);
const staffMember=member=>memberId(member)===guild.ownerId||hasAnyRole(member,[cfg.roles.director,cfg.roles.coordinator,cfg.roles.supervisor,cfg.roles.admin,cfg.roles.moderator,cfg.roles.support,cfg.roles.apprentice,cfg.roles.staffPoint,...(cfg.roles.staff??[])]);
const closer=(member,kind)=>member.id===guild.ownerId||mayClose(ids(member),cfg.roles,kind);
async function reply(i,text) {
  const data={content:text,allowedMentions:{parse:[]}};
  if(i.deferred||i.replied) return i.editReply(data);
  return i.reply({...data,flags:MessageFlags.Ephemeral});
}
async function privateReply(i) {if(!i.deferred&&!i.replied) await i.deferReply({flags:MessageFlags.Ephemeral});}
async function channel(id) {
  if(!/^\d{17,20}$/.test(String(id??''))) throw Error('ID de canal não configurado ou inválido. Configure o canal necessário pelo /menu.');
  const c=await guild.channels.fetch(id);
  if(!isSendableTextChannel(c)) throw Error('Canal de texto indisponível: '+id);
  return c;
}
async function dm(user,text,components=[]) {
  try {await (await client.users.fetch(user)).send({content:text,components,allowedMentions:{parse:[]}});return true;}
  catch(error) {
    const privateMessageBlocked=[50007,10013,50278].includes(Number(error.code))
      ||/Cannot send messages to this user|no mutual guilds/i.test(String(error.message??''));
    if(!privateMessageBlocked)errorLog(error,'mensagem privada');
    return false;
  }
}
const auditLabels = {
  autor:'Responsável', responsavel:'Responsável', encerradoPor:'Encerrado por', avaliador:'Avaliador',
  usuario:'Membro', jogador:'Cidadão', membro:'Membro', atendente:'Atendente',
  canal:'Canal', comando:'Comando', opcoes:'Opções utilizadas', ticket:'Ticket', tipo:'Tipo',
  motivo:'Motivo', observacao:'Observação', idFiveM:'ID no FiveM', gameId:'ID no FiveM',
  alinhamento:'Alinhamento', registro:'Registro', sugestao:'Sugestão', painel:'Painel',
  funcionalidade:'Funcionalidade', novoId:'Novo valor', valor:'Valor', mensagem:'Mensagem',
  status:'Situação', tempo:'Duração', data:'Data', dmTranscript:'Transcript enviado por DM',
  dmEnviada:'Intimação enviada por DM', mensagemRemovida:'Mensagem removida',
  historicosPreservados:'Históricos preservados', secao:'Área', chave:'Configuração',
  apelido:'Novo apelido', origem:'Origem', count:'Quantidade', erro:'Erro',
  candidatura:'Inscrição', avaliado:'Colaborador avaliado', nota:'Nota', media:'Média',
  quantidade:'Quantidade', logPublicado:'Registro publicado nos logs', situacao:'Situação',
  aprovado:'Aprovado', categoria:'Categoria', personagem:'Personagem', id:'Identificador',
  atualizadoEm:'Atualizado em', resultado:'Resultado', token:'Token', acao:'Ação',
  operacao:'Operação', motivoRejeicao:'Motivo da reprovação', criadoEm:'Criado em',
  userId:'Membro', user_id:'Membro', discordId:'ID do Discord', discord_id:'ID do Discord',
  channelId:'Canal', channel_id:'Canal', roleId:'Cargo', role_id:'Cargo',
  messageId:'Mensagem', message_id:'Mensagem', ticketId:'Ticket', ticket_id:'Ticket',
  createdAt:'Criado em', created_at:'Criado em', closedAt:'Encerrado em', closed_at:'Encerrado em',
  oldValue:'Valor anterior', old_value:'Valor anterior', newValue:'Novo valor', new_value:'Novo valor',
  system:'Sistema', source:'Origem', action:'Ação', target:'Alvo', reason:'Motivo',
  duration:'Duração', attachment:'Anexo', attachments:'Anexos'
};
function auditKeyLabel(key) {
  return auditLabels[key] ?? String(key).replace(/([A-Z])/g,' $1').replaceAll('_',' ').replaceAll('-', ' ').replace(/^./,c=>c.toUpperCase());
}
function auditValue(key,value) {
  if(value===null||value===undefined||value==='')return '—';
  if(typeof value==='boolean')return value?'✅ Sim':'❌ Não';
  if(typeof value==='string' && /^[\[{]/.test(value.trim())) {
    try { const parsed=JSON.parse(value); if(parsed && typeof parsed==='object') return auditValue(key,parsed); } catch {}
  }
  if(Array.isArray(value)) {
    if(!value.length)return 'Nenhum';
    return value.map(item=>typeof item==='object'&&item!==null?auditValue(key,item):String(item)).map(item=>`• ${item}`).join('\n').slice(0,1000);
  }
  if(typeof value==='object') {
    const format=(object,depth=0)=>Object.entries(object??{}).map(([k,v])=>{
      const label=auditKeyLabel(k);
      if(v===null||v===undefined||v==='')return null;
      if(Array.isArray(v))return `${'  '.repeat(depth)}${label}: ${v.map(item=>typeof item==='object'&&item!==null?auditValue(k,item):String(item)).join(', ')}`;
      if(typeof v==='object')return `${'  '.repeat(depth)}${label}:\n${format(v,depth+1)}`;
      return `${'  '.repeat(depth)}${label}: ${String(v)}`;
    }).filter(Boolean).join('\n');
    return format(value).slice(0,1000)||'—';
  }
  const text=String(value);
  if(/^\d{17,20}$/.test(text)) {
    if(/canal|channel/i.test(key))return `<#${text}>`;
    if(/cargo|role/i.test(key))return `<@&${text}>`;
    if(/usuario|jogador|membro|autor|responsavel|avaliador|atendente|encerradoPor|userId|user_id/i.test(key))return `<@${text}>`;
    return `\`${text}\``;
  }
  if(key==='comando')return `/${text.replace(/^\//,'')}`;
  if(/^\d{4}-\d\d-\d\dT/.test(text))return `<t:${Math.floor(new Date(text).getTime()/1000)}:F>`;
  return text.slice(0,1000);
}
function auditEmbed(event,details={},kind='general') {
  const normalized=String(event).toLowerCase();
  let color='#344054',icon='📋';
  if(/falha|erro|ban|reprov|denúncia/.test(normalized)){color='#b42318';icon='🚨';}
  else if(/ticket/.test(normalized)){color='#2563eb';icon='🎫';}
  else if(/allowlist|whitelist|passaporte/.test(normalized)){color='#0f766e';icon='🛂';}
  else if(/entrada|saída|saida|membro/.test(normalized)){color='#0891b2';icon='👥';}
  else if(/config|painel|comando/.test(normalized)){color='#7c3aed';icon='⚙️';}
  else if(/alinhamento|advert|registro adv|punição|punicao|modera/.test(normalized)){color='#d97706';icon='🛡️';}
  else if(/aprov|liber|conclu|criado|atualizado|enviado/.test(normalized)){color='#15803d';icon='✅';}
  if(kind==='moderation'&&!/falha|erro|ban|reprov/.test(normalized)){color='#d97706';icon='🛡️';}
  const card=base(cfg,`${icon} ${event}`,'Registro automático do sistema Avenida Brasil.')
    .setColor(color).setAuthor({name:`${cfg.botName||'Avenida Brasil'} • AUDITORIA`})
    .setFooter({text:'Avenida Brasil • Registro oficial'}).setTimestamp(new Date());
  const entries=Object.entries(details??{}).filter(([,value])=>value!==undefined);
  for(const [key,value] of entries.slice(0,20)) {
    const label=auditKeyLabel(key);
    card.addFields({name:label.slice(0,256),value:auditValue(key,value)||'—',inline:!['motivo','observacao','opcoes','mensagem','erro'].includes(key)});
  }
  return card;
}
async function audit(event,details) {
  db.audit(event,details);
  if(!cfg.channels.logs)return; // Sem canal configurado: mantém registro local, sem gerar erro falso.
  try {
    let card;
    if(['Allowlist aprovada','Allowlist reprovada'].includes(event)) {
      const label=async id=>{
        const member=await guild.members.fetch(id).catch(()=>null);
        const user=member?.user??await client.users.fetch(id).catch(()=>null);
        return user?`${member?.displayName??user.globalName??user.username} (@${user.username})`:'Usuário indisponível';
      };
      const [player,evaluator]=await Promise.all([label(details.jogador),label(details.avaliador)]);
      card=allowlistRecord(cfg,event,details,player,evaluator).setColor(event==='Allowlist aprovada'?'#15803d':'#b42318').setTimestamp(new Date());
    } else card=auditEmbed(event,details);
    await (await channel(cfg.channels.logs)).send({embeds:[card],allowedMentions:{parse:[]}});
  } catch(error) {errorLog(error,'registro '+event);}
}
async function moderationAudit(event,details) {
  await audit(event,details);
  if(!cfg.channels.moderationLogs)return;
  try {await (await channel(cfg.channels.moderationLogs)).send({embeds:[auditEmbed(event,details,'moderation')],allowedMentions:{parse:[]}});}
  catch(error) {errorLog(error,'registro de moderação '+event);}
}
function replaceConfigObject(target, source) {
  for (const key of Object.keys(target)) if (!(key in source)) delete target[key];
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (!target[key] || typeof target[key] !== 'object' || Array.isArray(target[key])) target[key] = {};
      replaceConfigObject(target[key], value);
    } else target[key] = value;
  }
  return target;
}
export function getRuntimeConfig() { return cfg; }
const extended=installExtendedFeatures({client,db,getGuild:()=>guild,getConfig:()=>cfg,
  saveConfig:async next=>{
    const rolesRef=cfg.roles, channelsRef=cfg.channels;
    replaceConfigObject(rolesRef,next.roles??{}); replaceConfigObject(channelsRef,next.channels??{});
    cfg={...next,roles:rolesRef,channels:channelsRef};
    db.set('config',cfg);
  },audit,moderationAudit,
  onConfigChanged:async({type,key})=>{
    if(!guild)return {restartRequired:true};
    const privateChannelKeys=['ticketHistory','logs','moderationLogs','allowlistLogs','cityLogs'];
    if(type==='role'||type==='category'||(type==='channel'&&privateChannelKeys.includes(key))) {
      await preparePrivateAreas();
      return {applied:true};
    }
    // Os painéis nunca são criados automaticamente; módulos auxiliares apenas atualizam mensagens registradas pelo /painel.
    return {restartRequired:false};
  }});
const adminUi=installAdminInterfaces({client,db,getGuild:()=>guild,getConfig:()=>cfg,
  saveConfig:async next=>{
    const rolesRef=cfg.roles, channelsRef=cfg.channels;
    replaceConfigObject(rolesRef,next.roles??{}); replaceConfigObject(channelsRef,next.channels??{});
    cfg={...next,roles:rolesRef,channels:channelsRef}; db.set('config',cfg);
  },
  publishPanel:async(kind,channelId,force=false,spec={})=>publishPanel(kind,channelId,force,spec),
  updatePanel:async(panel,spec={})=>updatePanel({...panel,spec:JSON.stringify(spec)}),
  audit,canManage:(member,g,roles)=>director(member)||member?.permissions?.has?.(P.ManageGuild),
  onConfigChanged:async({type,key,id})=>{
    if(!guild)return {restartRequired:true};
    const privateChannelKeys=['ticketHistory','logs','moderationLogs','review','allowlistLogs','cityLogs'];
    if(type==='role'||type==='category'||(type==='channel'&&privateChannelKeys.includes(key))) {
      await preparePrivateAreas();
      if(type==='role'||['ticketHistory','logs','moderationLogs','review','allowlistLogs','cityLogs'].includes(key)) {
        const hook=client.avenidaConfigHooks?.get(`${type}:${key}`);if(hook)await hook();
        return {applied:true};
      }
    }
    const configHook=client.avenidaConfigHooks?.get(`${type}:${key}`);
    if(configHook)await configHook();
    if(type==='channel'&&key==='allowlist'&&id&&cfg.roles.visitor) {
      const target=await channel(id);
      await target.permissionOverwrites.edit(cfg.roles.visitor,{ViewChannel:true,ReadMessageHistory:true},{reason:'Acesso do cargo Visitante ao painel de allowlist'});
      return {applied:true};
    }
    return {restartRequired:type==='channel'};
  }
});
const renameWebhook=diagnosticMode?null:startRenameWebhook({token:process.env.RENAME_WEBHOOK_TOKEN,host:process.env.RENAME_WEBHOOK_HOST||'127.0.0.1',port:process.env.RENAME_WEBHOOK_PORT||30129,
  onRename:async({discordId,nickname})=>{
    if(!guild)throw Error('Discord ainda não conectado');
    const member=await guild.members.fetch(discordId).catch(()=>null);
    if(!member)throw Error('Membro não encontrado no servidor');
    if(member.id===guild.ownerId)throw Error('O apelido do proprietário não pode ser alterado pelo webhook');
    await member.setNickname(nickname,'Atualização autorizada pelo resource Avenida Brasil FiveM');
    await audit('Apelido alterado por integração FiveM',{usuario:member.id,apelido:nickname,origem:'rename webhook'});
    return {discordId:member.id,nickname:member.nickname??nickname};
  }});
async function backupProjectData() {
  const databaseBackup=await db.backup('data/backups');
  const transcripts='data/transcripts';
  for(const folder of ['transcripts','assets']) {
    const source=path.join('data',folder);
    if(fs.existsSync(source)) {
      const mirror=path.join('data/backups',folder);
      fs.mkdirSync(mirror,{recursive:true});
      fs.cpSync(source,mirror,{recursive:true,force:true});
    }
  }
  return databaseBackup;
}
function modal(id,title,fields) {
  return new ModalBuilder().setCustomId(id).setTitle(title.slice(0,45)).addComponents(fields.map(f=>row(
    new TextInputBuilder().setCustomId(f.id).setLabel(f.label.slice(0,45)).setStyle(f.short?TextInputStyle.Short:TextInputStyle.Paragraph)
      .setRequired(f.required!==false).setMaxLength(f.max??2000).setPlaceholder(f.placeholder??'Escreva aqui…')
  )));
}
function overwrites(user,kind) {
  const staff=kind==='allowlist'?managementRoleIds(cfg.roles):ticketStaffRoleIds(kind,cfg.roles);
  const readWrite=[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles,P.EmbedLinks];
  return [{id:guild.id,deny:[P.ViewChannel]},
    {id:client.user.id,allow:[...readWrite,P.ManageChannels,P.ManageMessages]},
    ...staff.map(id=>({id,allow:readWrite})),
    // Candidate answers use modals; they cannot flood the private channel with messages.
    {id:user,type:1,allow:kind==='allowlist'?[P.ViewChannel,P.ReadMessageHistory,P.UseApplicationCommands]:readWrite,
      deny:kind==='allowlist'?[P.SendMessages,P.CreatePublicThreads,P.CreatePrivateThreads]:[P.CreatePublicThreads,P.CreatePrivateThreads]}];
}
async function privateChannel(user,kind,name,topic) {
  return locks.run('private-channel-capacity',async()=>{
    await guild.channels.fetch();
    const baseId=kind==='allowlist'?cfg.channels.allowlistCategory:ticketCategoryId(kind,cfg.channels);
    const initial=await guild.channels.fetch(baseId);
    if(initial?.type!==ChannelType.GuildCategory) throw Error('Categoria privada não encontrada. Execute /diagnostico.');
    let parent=initial;
    const count=id=>guild.channels.cache.filter(c=>c.parentId===id).size;
    if(count(parent.id)>=50) {
      const prefix=kind==='allowlist'?'ALLOWLIST':`TICKETS • ${kind.toUpperCase()}`;
      const overflow=guild.channels.cache.filter(c=>c.type===ChannelType.GuildCategory&&c.name.startsWith(prefix+' • '));
      parent=overflow.find(c=>count(c.id)<50);
      if(!parent) parent=await guild.channels.create({name:`${prefix} • ${overflow.size+2}`,type:ChannelType.GuildCategory,
        permissionOverwrites:[{id:guild.id,deny:[P.ViewChannel]},{id:client.user.id,allow:[P.ViewChannel,P.ManageChannels]},...(kind==='allowlist'?managementRoleIds(cfg.roles):ticketStaffRoleIds(kind,cfg.roles)).map(id=>({id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory]}))],reason:'Capacidade adicional de atendimentos privados'});
    }
    if(guild.channels.cache.size>=490) throw Error('O servidor está próximo do limite de canais do Discord. Tente mais tarde ou procure a equipe.');
    return guild.channels.create({name,type:ChannelType.GuildText,parent:parent.id,topic,
      permissionOverwrites:overwrites(user,kind),reason:'Atendimento privado Avenida Brasil'});
  });
}

async function diagnostic() {
  await guild.roles.fetch();await guild.channels.fetch();
  const me=await guild.members.fetchMe();const problems=[];
  const required=[P.ManageChannels,P.ManageRoles,P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles,P.EmbedLinks];
  if(!me.permissions.has(required))problems.push('O bot precisa de Gerenciar canais/cargos, Ver canais, Enviar mensagens, Ler histórico, Anexar arquivos e Inserir links.');
  for(const [key,id] of Object.entries(cfg.roles)) {
    if(typeof id!=='string'||!id.trim())continue;
    const role=guild.roles.cache.get(id);
    if(!role)problems.push('Cargo ausente: '+key);
    if(['visitor','citizen'].includes(key)&&role&&role.comparePositionTo(me.roles.highest)>=0)problems.push('O cargo do bot precisa estar acima de '+role.name);
  }
  for(const [key,label] of hierarchyRoleOrder) {
    const id=cfg.roles?.[key];
    if(!id)problems.push(`Hierarquia: configure o ID do cargo ${label} (${key}).`);
    else if(!guild.roles.cache.has(id))problems.push(`Hierarquia: o cargo ${label} (${id}) não existe no servidor.`);
  }
  for(const [key,id] of Object.entries(cfg.channels.ticketCategories??{})) {
    const category=guild.channels.cache.get(id);
    if(!category)problems.push(`Categoria de ticket ausente: ${key} (${id}).`);
    else if(category.type!==ChannelType.GuildCategory)problems.push(`A categoria de ticket ${key} precisa ser uma categoria do Discord.`);
    else if(!category.permissionsFor(me)?.has(P.ViewChannel))problems.push(`Bot sem acesso à categoria de ticket ${key}.`);
    if(category&&category.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel))problems.push(`A categoria de ticket ${key} está visível para @everyone; execute npm run preparar-areas.`);
  }
  for(const roleKey of ['staffPoint','finance']) {
    const id=cfg.roles?.[roleKey];
    if(!id||!guild.roles.cache.has(id))problems.push(`Cargo obrigatório de tickets ausente: ${roleKey} (${id??'não configurado'}).`);
  }
  if(!cfg.channels.review)problems.push('Canal de avaliação da allowlist não configurado (channels.review).');
  if(!cfg.channels.allowlist&&!cfg.channels.galeao)problems.push('Canal de abertura da allowlist não configurado (channels.allowlist).');
  for(const [key,id] of Object.entries(cfg.channels)) {
    if(typeof id!=='string'||!id.trim())continue;
    const c=guild.channels.cache.get(id);
    if(!c) {problems.push('Canal/categoria ausente: '+key);continue;}
    if(key.endsWith('Category')) {
      if(c.type!==ChannelType.GuildCategory)problems.push('Tipo incorreto: '+key);
    } else if(c.type!==ChannelType.GuildText)problems.push('Tipo incorreto: '+key);
    if(!c.permissionsFor(me)?.has([P.ViewChannel,...(key.endsWith('Category')?[]:[P.SendMessages,P.ReadMessageHistory])]))problems.push('Bot sem acesso em '+key);
    if(['review','ticketHistory','logs','ticketCategory','allowlistCategory'].includes(key)&&c.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel))problems.push('Área deve estar oculta para @everyone: '+c.name);
  }
  if(cfg.channels.logs&&cfg.channels.ticketHistory&&cfg.channels.logs===cfg.channels.ticketHistory) {
    problems.push('Os canais logs e ticketHistory usam o mesmo ID. Separe-os para que o histórico de tickets possa ter acesso próprio para Suporte; a Central de Logs mantém acesso restrito à Direção e Administração.');
  }
  for(const key of ['review','logs','moderationLogs']) {
    const c=guild.channels.cache.get(cfg.channels[key]);
    if(c) for(const role of guild.roles.cache.values()) {
      if(role.id===guild.id||role.managed||role.permissions.has(P.Administrator)||managementRoleIds(cfg.roles).includes(role.id)||(key==='moderationLogs'&&role.id===cfg.roles.moderator))continue;
      if(c.permissionsFor(role)?.has(P.ViewChannel))problems.push(`Acesso excessivo: ${role.name} consegue ver ${c.name}`);
    }
  }
  return [...new Set(problems)];
}

// ---------------- Allowlist: partial answers live only in RAM ----------------
async function questionMessage(s,warning='') {
  const embed=base(cfg,`🛂 Pergunta ${s.index+1}/${questions.length}`,questions[s.index])
    .addFields({name:'Prazo',value:`Responda até <t:${Math.floor(s.deadline/1000)}:R>. Ao expirar, toda esta tentativa será apagada.`});
  if(s.index===2)embed.addFields({name:'História do personagem',value:'Escreva pelo menos **5 linhas separadas com Enter ou 350 caracteres**. Texto corrido também é aceito ao atingir 350 caracteres.'});
  if(warning)embed.addFields({name:'⚠️ Confira sua resposta',value:warning.slice(0,1000)});
  return {content:'',embeds:[embed],components:[row(btn(`al:answer:${s.index}`,'📝 Responder',ButtonStyle.Primary))],allowedMentions:{parse:[]}};
}

// AVENIDA ALLOWLIST ADVANCE V2: edit the canonical question before committing RAM state.
async function editAllowlistQuestion(s,payload) {
  for(let attempt=0;attempt<3;attempt++){
    try {
      const c=await channel(s.channel);
      return await c.messages.edit(s.message,payload);
    }catch(error){
      const retryable=Number(error.status)>=500||Number(error.status)===429||['ECONNRESET','ETIMEDOUT','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(error.code);
      if(!retryable||attempt===2)throw error;
      await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));
    }
  }
}

async function deleteSession(s,notify=false) {
  sessions.delete(s.user);
  s.answers.length=0;delete s.draft;
  db.run('DELETE FROM sessions WHERE user_id=?',s.user);
  if(!s.channel)return;
  try {const c=await guild.channels.fetch(s.channel);if(c)await c.delete('Tentativa de allowlist encerrada; sem respostas parciais salvas');}
  catch(error) {
    if(error.code!==10003) {
      // Keep only a channel pointer so the cleanup can retry; never store answers.
      db.run('INSERT OR IGNORE INTO sessions(user_id,channel_id,created_at) VALUES(?,?,?)',s.user,s.channel,Date.now());
      errorLog(error,'limpeza de allowlist');
    }
  }
  if(notify)await dm(s.user,'Sua tentativa de allowlist expirou. As respostas parciais foram apagadas. Você pode começar novamente pelo Galeão.');
}
async function startAllowlist(i) {
  await privateReply(i);
  await locks.run('al-user:'+i.user.id,async()=>{
    const member=await guild.members.fetch(i.user.id);
    if(member.roles.cache.has(cfg.roles.citizen))return reply(i,'Você já tem o cargo Cidadão.');
    const active=sessions.get(i.user.id);
    if(active)return reply(i,`Você já está respondendo em <#${active.channel}>.`);
    const pending=db.activeApplication(i.user.id);
    if(pending)return reply(i,`Sua candidatura #${pending.id} está aguardando avaliação. Não é necessário enviar outra.`);
    if(db.get('SELECT 1 FROM sessions WHERE user_id=?',i.user.id))return reply(i,'Sua tentativa anterior está sendo limpa. Tente novamente em instantes.');
    const last=db.get("SELECT decided_at FROM applications WHERE user_id=? AND status='rejected' ORDER BY id DESC LIMIT 1",i.user.id);
    if(last&&Date.now()-last.decided_at<cfg.reapplyMinutes*60000)return reply(i,'Aguarde o prazo configurado para uma nova tentativa.');
    db.run("INSERT INTO sessions(user_id,channel_id,created_at,step,answers,deadline,character_name,message_id,identity_verified) VALUES(?,?,?,0,'[]',0,'','',0)",i.user.id,null,Date.now());
    let c;
    try {
      c=await heavy.run(()=>privateChannel(i.user.id,'allowlist','passaporte-'+i.user.id.slice(-8),'avenida:allowlist:'+i.user.id));
      db.run('UPDATE sessions SET channel_id=? WHERE user_id=?',c.id,i.user.id);
      const s={user:i.user.id,channel:c.id,index:0,answers:[],deadline:Date.now()+cfg.questionSeconds*1000,message:null};
      const m=await c.send(await questionMessage(s));s.message=m.id;sessions.set(s.user,s);
      await reply(i,`Sua allowlist começou em <#${c.id}>. Você tem ${Math.max(1,Math.round(cfg.questionSeconds/60))} minutos por pergunta. Use o botão Responder; não é preciso enviar mensagens no canal.`);
    } catch(error) {
      if(c)await deleteSession({user:i.user.id,channel:c.id,answers:[]});
      else db.run('DELETE FROM sessions WHERE user_id=?',i.user.id);
      throw error;
    }
  });
}
async function answerButton(i,index) {
  const s=sessions.get(i.user.id);
  if(!s||s.channel!==i.channelId||s.index!==index||Date.now()>=s.deadline)return reply(i,'Esta pergunta expirou ou já foi respondida.');
  const input=new TextInputBuilder().setCustomId('answer').setLabel(index===2?'História — 5 linhas ou 350 caracteres':'Sua resposta')
    .setStyle(index<2?TextInputStyle.Short:TextInputStyle.Paragraph).setRequired(true).setMaxLength(3000)
    .setPlaceholder(index===2?'Conte o passado, os objetivos e as motivações do personagem.':'Escreva aqui…');
  if(s.draft?.index===index&&s.draft.answer)input.setValue(s.draft.answer);
  await i.showModal(new ModalBuilder().setCustomId(`al:submit:${index}`).setTitle('Resposta '+(index+1)+' de '+questions.length).addComponents(row(input)));
}

async function submitAnswer(i,index) {
  await i.deferUpdate();
  await locks.run('al-user:'+i.user.id,async()=>{
    const s=sessions.get(i.user.id);
    if(!s||s.channel!==i.channelId||s.index!==index)return;
    if(Date.now()>=s.deadline){await deleteSession(s,true);return;}
    const answer=normalizeAnswer(i.fields.getTextInputValue('answer'));
    s.draft={index,answer};
    const invalid=validateAnswer(index,answer);
    if(invalid){
      await editAllowlistQuestion(s,await questionMessage(s,invalid+' O prazo original continua correndo.'));
      return;
    }
    const nextAnswers=[...s.answers,answer];
    if(index+1===questions.length){
      const existing=db.activeApplication(s.user);
      const applicationId=existing?.id??Number(db.run('INSERT INTO applications(user_id,answers,created_at) VALUES(?,?,?)',s.user,JSON.stringify(nextAnswers),Date.now()).lastInsertRowid);
      try{await editAllowlistQuestion(s,{content:`✅ Candidatura #${applicationId} enviada. Aguarde avaliação da Direção ou Administração.`,embeds:[],components:[],allowedMentions:{parse:[]}});}catch(error){errorLog(error,'aviso final da allowlist');}
      const user=s.user;
      await deleteSession(s);
      await dm(user,`Sua allowlist #${applicationId} está **aguardando avaliação**. Você receberá o resultado por mensagem privada, se suas DMs estiverem abertas.`);
      try{await postApplicationReview(applicationId);}catch(error){errorLog(error,'publicação da candidatura no canal de análise');}
      return;
    }
    const next={...s,index:index+1,answers:nextAnswers,deadline:Date.now()+cfg.questionSeconds*1000};
    delete next.draft;
    try{
      await editAllowlistQuestion(s,await questionMessage(next));
    }catch(error){
      errorLog(error,'avanço de pergunta da allowlist');
      try{await i.editReply(await questionMessage(s,'O Discord não conseguiu atualizar a pergunta. Clique em Responder e envie novamente; o texto ficou preenchido. O prazo original continua correndo.'));}catch{}
      return;
    }
    // Keep the same session object for the expiry worker, but commit only after Discord accepts the edit.
    Object.assign(s,next);
    delete s.draft;
  });
}

// ---------------- Allowlist: one application card per player ----------------
function applicationReviewPayload(a) {
  const answers=JSON.parse(a.answers||'[]');
  const fullText=questions.map((question,index)=>`PERGUNTA ${index+1}\n${question}\n\nRESPOSTA\n${String(answers[index]??'—')}\n`).join('\n'+'─'.repeat(48)+'\n\n');
  // O limite da descrição de um embed do Discord é 4.096 caracteres.
  // Reservamos espaço para os metadados e para o aviso; o TXT anexo mantém
  // todas as respostas, inclusive quando o conteúdo ultrapassa esse limite.
  const descriptionPrefix=`**Candidato:** <@${a.user_id}>\n**Personagem:** ${String(answers[0]??'Não informado').slice(0,100)}\n**Enviada:** <t:${Math.floor(a.created_at/1000)}:F>\n**Status:** ${a.status==='reviewing'?'Em avaliação':'Aguardando avaliação'}\n\n`;
  const attachmentNotice='\n\n📎 As respostas completas estão no arquivo anexado.';
  const maxDescriptionLength=4096;
  const availableWithNotice=maxDescriptionLength-descriptionPrefix.length-attachmentNotice.length;
  const availableWithoutNotice=maxDescriptionLength-descriptionPrefix.length;
  const willAttachNotice=fullText.length>availableWithoutNotice;
  const visible=fullText.slice(0,Math.max(0,willAttachNotice?availableWithNotice:availableWithoutNotice));
  const description=descriptionPrefix+visible+(willAttachNotice?attachmentNotice:'');
  const embed=base(cfg,`🛂 INSCRIÇÃO DE ALLOWLIST • #${a.id}`,description)
    .setColor(a.status==='reviewing'?'#2563eb':'#0f766e')
    .setFooter({text:`Avenida Brasil • Avaliação individual • Inscrição #${a.id}`});
  const file=new AttachmentBuilder(Buffer.from(fullText,'utf8'),{name:`allowlist-${a.id}-perguntas-e-respostas.txt`});
  return {embeds:[embed],files:[file],components:[row(
    btn(`review:claim:${a.id}`,'👤 Assumir'),
    btn(`review:approve:${a.id}`,'✅ Aprovar para entrevista',ButtonStyle.Success),
    btn(`review:reject:${a.id}`,'❌ Reprovar',ButtonStyle.Danger)
  )],allowedMentions:{parse:[]}};
}
async function postApplicationReview(id) {
  const a=db.get('SELECT * FROM applications WHERE id=?',id);
  if(!a||!['pending','reviewing'].includes(a.status))return false;
  const reviewChannel=await channel(cfg.channels.review);
  const payload=applicationReviewPayload(a);
  let message=null;
  if(a.review_message_id&&a.review_channel_id===reviewChannel.id) {
    message=await reviewChannel.messages.fetch(a.review_message_id).catch(()=>null);
  }
  if(message) await message.edit(payload);
  else {
    message=await reviewChannel.send(payload);
    db.run('UPDATE applications SET review_channel_id=?,review_message_id=? WHERE id=?',reviewChannel.id,message.id,id);
  }
  return true;
}
async function removeApplicationReview(a) {
  const channelId=a.review_channel_id||cfg.channels.review;
  if(!channelId||!a.review_message_id)return false;
  const target=await guild.channels.fetch(channelId).catch(()=>null);
  const message=await target?.messages.fetch(a.review_message_id).catch(()=>null);
  if(message?.author?.id===client.user.id) {
    try { await message.delete('Candidatura concluída; registro encaminhado aos logs da allowlist.'); }
    catch(error) {
      // Se a permissão de excluir mensagens estiver ausente, pelo menos desativa
      // todos os botões para impedir uma segunda decisão na mesma inscrição.
      try { await message.edit({components:[],content:'✅ Esta inscrição foi concluída. Consulte o resultado nos logs da allowlist.',allowedMentions:{parse:[]}}); }
      catch { throw error; }
    }
  }
  db.run("UPDATE applications SET review_message_id='',review_channel_id='' WHERE id=?",a.id);
  return Boolean(message);
}
async function logAllowlistDecision(a,event,actor,reason='') {
  const details={candidatura:a.id,jogador:a.user_id,personagem:a.character_name||JSON.parse(a.answers||'[]')[0]||'Não informado',responsavel:actor,motivo:reason||'—',etapa:event};
  db.audit(event,details);
  if(cfg.channels.allowlistLogs) {
    const card=auditEmbed(event,details).setColor(event.toLowerCase().includes('reprov')?'#b42318':'#15803d');
    await (await channel(cfg.channels.allowlistLogs)).send({embeds:[card],allowedMentions:{parse:[]}});
  }
}
function requireVisible(id) {
  const a=db.get("SELECT * FROM applications WHERE id=? AND status IN ('pending','reviewing','processing')",id);
  if(!a)throw Error('Esta candidatura não está mais aguardando avaliação.');
  return a;
}
async function viewAnswers(i,id,page) {
  if(!reviewer(i.member))return reply(i,'Somente Direção, Coordenação, Supervisão ou Administração podem ler candidaturas.');
  const a=requireVisible(id);const answers=JSON.parse(a.answers);const lastPage=Math.max(0,questions.length-1);page=Math.max(0,Math.min(lastPage,page));
  const payload={embeds:[base(cfg,`Allowlist #${id} • ${page+1}/${questions.length}`,`**${questions[page]}**\n\n${answers[page]}`)],
    components:[row(btn(`review:view:${id}:${page-1}`,'◀ Anterior').setDisabled(page===0),btn(`review:view:${id}:${page+1}`,'Próxima ▶').setDisabled(page===lastPage))],allowedMentions:{parse:[]}};
  if(i.isButton()&&i.message.flags.has(MessageFlags.Ephemeral))await i.update(payload);
  else await i.reply({...payload,flags:MessageFlags.Ephemeral});
}
async function claimApplication(i,id) {
  await privateReply(i);if(!reviewer(i.member))return reply(i,'Somente Direção, Coordenação, Supervisão ou Administração.');
  await locks.run('application:'+id,async()=>{
    const a=requireVisible(id);
    if(a.claimed_by&&a.claimed_by!==i.user.id&&!director(i.member))return reply(i,'Esta candidatura já está com outro avaliador.');
    db.run("UPDATE applications SET claimed_by=?,status='reviewing' WHERE id=? AND status IN ('pending','reviewing')",i.user.id,id);
    await postApplicationReview(id);
    await reply(i,'Você assumiu a avaliação desta inscrição.');
  });
}
async function decide(i,id,approved,reason) {
  await privateReply(i);if(!reviewer(i.member))return reply(i,'Somente Direção, Coordenação, Supervisão ou Administração podem decidir.');
  await locks.run('application:'+id,async()=>{
    const a=requireVisible(id);
    if(a.status==='processing')return reply(i,'Esta decisão já está sendo aplicada.');
    if(a.claimed_by&&a.claimed_by!==i.user.id)return reply(i,'Esta candidatura está com outro avaliador.');
    db.run("UPDATE applications SET status='processing',reviewer=?,reason=? WHERE id=?",i.user.id,reason,id);
    try {
      if(approved) {
        if(!cfg.roles.waitingInterview)throw Error('Configure o cargo Aguardando entrevista pelo /menu antes de aprovar inscrições.');
        const member=await guild.members.fetch(a.user_id);
        await member.roles.add(cfg.roles.waitingInterview,'Allowlist aprovada para entrevista #'+id);
        if(cfg.roles.visitor)await member.roles.remove(cfg.roles.visitor,'Allowlist aprovada para entrevista #'+id);
      }
      db.run('UPDATE applications SET status=?,decided_at=? WHERE id=?',approved?'awaiting_interview':'rejected',Date.now(),id);
    }catch(error) {
      db.run("UPDATE applications SET status='reviewing' WHERE id=?",id);throw error;
    }
    const finalRow=db.get('SELECT * FROM applications WHERE id=?',id);
    await removeApplicationReview(finalRow).catch(error=>errorLog(error,'remoção do embed de candidatura'));
    await logAllowlistDecision(finalRow,approved?'Allowlist aprovada para entrevista':'Allowlist reprovada',i.user.id,reason).catch(error=>errorLog(error,'log da allowlist'));
    const sent=await dm(a.user_id,approved
      ?`Sua allowlist #${id} foi aprovada na primeira etapa. Você recebeu o cargo **Aguardando entrevista**. Aguarde a equipe chamar você para a entrevista. Após a entrevista, a aprovação final será registrada pela equipe.`
      :`Sua allowlist #${id} foi reprovada.\n**Motivo:** ${reason||'Não informado'}`);
    db.run('UPDATE applications SET notified=? WHERE id=?',sent?1:2,id);
    await reply(i,approved?'✅ Inscrição aprovada para entrevista. O embed foi removido e o resultado foi registrado nos logs da allowlist. O cargo Cidadão ainda NÃO foi atribuído.':'❌ Inscrição reprovada. O embed foi removido e o resultado foi registrado nos logs da allowlist.');
  });
}
async function finalApprove(i,target,observation='') {
  await privateReply(i);
  if(!reviewer(i.member))return reply(i,'Somente Direção, Coordenação, Supervisão ou Administração podem realizar a aprovação final.');
  await locks.run('application-final:'+target.id,async()=>{
    const a=db.get("SELECT * FROM applications WHERE user_id=? AND status='awaiting_interview' ORDER BY id DESC LIMIT 1",target.id);
    if(!a)return reply(i,'Esse jogador não possui uma allowlist aprovada aguardando entrevista/aprovação final.');
    if(!cfg.roles.citizen)throw Error('Configure o cargo Cidadão pelo /menu.');
    const member=await guild.members.fetch(target.id);
    await member.roles.add(cfg.roles.citizen,'Aprovação final da allowlist #'+a.id);
    if(cfg.roles.waitingInterview)await member.roles.remove(cfg.roles.waitingInterview,'Entrevista concluída — allowlist #'+a.id);
    if(cfg.roles.visitor&&member.roles.cache.has(cfg.roles.visitor))await member.roles.remove(cfg.roles.visitor,'Aprovação final da allowlist #'+a.id);
    const now=Date.now();
    db.run("UPDATE applications SET status='approved',final_approved_by=?,final_approved_at=?,reason=? WHERE id=? AND status='awaiting_interview'",i.user.id,now,observation||a.reason||'',a.id);
    const completed=db.get('SELECT * FROM applications WHERE id=?',a.id);
    await logAllowlistDecision(completed,'Aprovação final da allowlist',i.user.id,observation||'Entrevista concluída').catch(error=>errorLog(error,'log da aprovação final'));
    const sent=await dm(target.id,`🎉 Sua allowlist #${a.id} foi aprovada definitivamente após a entrevista! Você recebeu o cargo **Cidadão**. A equipe poderá concluir a liberação do seu acesso à cidade.`);
    db.run('UPDATE applications SET notified=? WHERE id=?',sent?1:2,a.id);
    await reply(i,`✅ Aprovação final concluída para <@${target.id}>. Cargo Cidadão atribuído e Aguardando entrevista removido. DM ${sent?'enviada':'não entregue'}.`);
  });
}

// ---------------- Tickets ----------------
async function submitPassport(i) {
  await privateReply(i);
  await locks.run('passport:'+i.user.id,async()=>{
    const pending=db.get("SELECT * FROM releases WHERE user_id=? AND status='pending'",i.user.id);
    if(pending)return reply(i,`Você já tem a solicitação #${pending.id} aguardando liberação. Aguarde a equipe.`);
    const name=i.fields.getTextInputValue('name').trim();
    const releaseToken=i.fields.getTextInputValue('token').trim();
    if(!name||!releaseToken)return reply(i,'Preencha nome e token de liberação.');
    const id=Number(db.run('INSERT INTO releases(user_id,character_name,release_token,created_at) VALUES(?,?,?,?)',i.user.id,name,releaseToken,Date.now()).lastInsertRowid);
    try {
      await postRelease(id);
      await reply(i,`✅ Solicitação #${id} enviada de forma privada à Direção e Administração. Aguarde a liberação manual no jogo.`);
    }catch(error){await reply(i,`Sua solicitação #${id} foi salva e aguarda entrega à equipe. Não é necessário reenviar.`);errorLog(error,'entrega de passaporte');}
  });
}
function releasePayload(r) {
  const embed=base(cfg,`🪪 Liberação #${r.id}`,`**Jogador:** <@${r.user_id}>\n**Nome in-game:** ${r.character_name}\n**Enviado:** <t:${Math.floor(r.created_at/1000)}:R>`);
  if(r.status==='pending')embed.addFields({name:'Token de liberação do jogo',value:r.release_token},
    {name:'Ação da equipe',value:'Clique em Liberar no jogo para autorizar o token na cidade.'});
  else embed.addFields({name:'Resultado',value:(r.status==='released'?'✅ Liberado':'❌ Recusado')+`\nResponsável: <@${r.reviewer}>\n${r.reason??''}`});
  return {embeds:[embed],components:r.status==='pending'?[row(btn(`passport:released:${r.id}`,'✅ Liberar no jogo',ButtonStyle.Success),btn(`passport:reject:${r.id}`,'❌ Recusar',ButtonStyle.Danger))]:[],allowedMentions:{parse:[]}};
}
async function postRelease(id) {
  const r=db.get('SELECT * FROM releases WHERE id=?',id);
  if(r.message_id||r.status!=='pending')return;
  const message=await (await channel(cfg.channels.logs)).send(releasePayload(r));
  db.run('UPDATE releases SET message_id=? WHERE id=?',message.id,id);
}
async function decidePassport(i,id,approved,reason) {
  await privateReply(i);if(!reviewer(i.member))return reply(i,'Somente Direção, Coordenação, Supervisão ou Administração podem decidir liberações.');
  await locks.run('passport-decision:'+id,async()=>{
    const r=db.get('SELECT * FROM releases WHERE id=?',id);
    if(!r||r.status!=='pending')return reply(i,'Esta solicitação já foi concluída.');
    if(approved){
      const applicant=await guild.members.fetch(r.user_id);
      if(!applicant.roles.cache.has(cfg.roles.citizen))throw Error('O jogador precisa ter a allowlist aprovada e o cargo Cidadão.');
      await releaseGameToken({id:r.id,token:r.release_token,discord:r.user_id,reviewer:i.user.id});
    }
    const updated={...r,status:approved?'released':'rejected',reviewer:i.user.id,reason,release_token:''};
    const c=await channel(cfg.channels.logs);
    // Redact the token in the private message once the request is concluded.
    if(r.message_id)await c.messages.edit(r.message_id,releasePayload(updated));
    db.run('UPDATE releases SET status=?,reviewer=?,reason=?,release_token=? WHERE id=?',updated.status,i.user.id,reason,'',id);
    await dm(r.user_id,`Sua solicitação de passaporte #${id} foi **${approved?'liberada pela equipe':'recusada'}**.\n${reason}`);
    await reply(i,'Solicitação concluída e jogador notificado, se estiver com DMs abertas.');
  });
}

const ticketForms={
  suporte:[{id:'subject',label:'Assunto',short:true,max:150},{id:'details',label:'Como podemos ajudar?',max:2500}],
  financeiro:[{id:'subject',label:'Compra ou número do pedido',short:true,max:150},{id:'details',label:'Descreva o problema, sem dados de cartão',max:2500}],
  recurso_banimento:[{id:'gameId',label:'ID no FiveM',short:true,max:32},{id:'reason',label:'Por que deseja recorrer do banimento?',max:2500},{id:'proof',label:'Links de provas (opcional)',required:false,max:1500}],
  denuncia:[{id:'subject',label:'Jogador/ID denunciado',short:true,max:150},{id:'details',label:'Relato, data e horário',max:2500},{id:'proof',label:'Links de provas (opcional)',required:false,max:1500}],
  denuncia_staff:[{id:'subject',label:'Membro da staff envolvido',short:true,max:150},{id:'details',label:'Relato detalhado, data e horário',max:2500},{id:'proof',label:'Links de provas (opcional)',required:false,max:1500}],
  parceria:[{id:'subject',label:'Nome do projeto/canal',short:true,max:150},{id:'details',label:'Proposta de parceria',max:2500},{id:'proof',label:'Links e alcance (opcional)',required:false,max:1500}],
  comunidade:[{id:'subject',label:'Nome da comunidade e do grupo',short:true,max:150},{id:'size',label:'Quantidade de integrantes',short:true,max:50},{id:'details',label:'Apresentação e proposta do grupo',max:2500}]
};
function ticketHeader(t) {
  const embed=base(cfg,`${types[t.kind]} • #${t.id}`,`**Solicitante:** <@${t.user_id}>\n**Responsável:** ${t.claimed_by?'<@'+t.claimed_by+'>':'Aguardando equipe'}`+
    (t.kind==='financeiro'?'\n\n⚠️ Nunca envie senhas, códigos de autenticação ou dados completos de cartão.':''));
  for(const [key,value] of Object.entries(JSON.parse(t.form))) {
    const label=ticketForms[t.kind].find(f=>f.id===key)?.label??key;
    for(let offset=0;offset<value.length;offset+=1000)embed.addFields({name:label+(offset?' (continuação)':''),value:value.slice(offset,offset+1000)});
  }
  return {embeds:[embed],
    components:[
      row(btn(`ticket:claim:${t.id}`,'👤 Assumir'),btn(`ticket:notify:${t.id}`,'🔔 Notificar'),
        btn(`ticket:add:${t.id}`,'➕ Adicionar'),btn(`ticket:remove:${t.id}`,'➖ Remover'),
        btn(`ticket:close:${t.id}`,'🔒 Fechar',ButtonStyle.Danger)),
      row(btn(`ticket:note:${t.id}`,'📝 Adicionar observação'))
    ],allowedMentions:{parse:[]}};
}
async function createTicket(i,kind) {
  await privateReply(i);
  if(!types[kind])return reply(i,'Tipo de ticket inválido.');
  await locks.run('ticket-user:'+i.user.id,async()=>{
    const active=db.activeTicket(i.user.id);
    if(active)return reply(i,active.channel_id?`Você já tem um ticket em <#${active.channel_id}>.`:'Seu ticket já está sendo criado. Aguarde.');
    const form=Object.fromEntries(ticketForms[kind].map(f=>[f.id,i.fields.getTextInputValue(f.id).trim()]));
    const now=Date.now();
    const id=Number(db.run("INSERT INTO tickets(user_id,kind,form,status,created_at,last_at) VALUES(?,?,?,'creating',?,?)",i.user.id,kind,JSON.stringify(form),now,now).lastInsertRowid);
    let c;
    try {
      c=await heavy.run(()=>privateChannel(i.user.id,kind,`${kind}-${id}`,`avenida:ticket:${id}:${i.user.id}`));
      db.run('UPDATE tickets SET channel_id=? WHERE id=?',c.id,id);
      const header=await c.send(ticketHeader(db.get('SELECT * FROM tickets WHERE id=?',id)));
      db.run("UPDATE tickets SET status='open',header_id=? WHERE id=?",header.id,id);
      await reply(i,`✅ Seu atendimento foi aberto em <#${c.id}>.`);
      await audit('Ticket aberto',{ticket:id,tipo:kind,jogador:i.user.id});
    }catch(error) {
      if(c) {
        // Preserve a private channel if it was created; do not open a duplicate on retry.
        db.run("UPDATE tickets SET channel_id=?,status='open' WHERE id=?",c.id,id);
      } else db.run("UPDATE tickets SET status='failed' WHERE id=?",id);
      throw error;
    }
  });
}
function getTicket(id,channelId) {
  const t=db.get('SELECT * FROM tickets WHERE id=?',id);
  if(!t||t.channel_id!==channelId||t.status!=='open')throw Error('Este ticket não está aberto neste canal.');
  return t;
}
async function claimTicket(i,id) {
  await privateReply(i);
  await locks.run('ticket:'+id,async()=>{
    const t=getTicket(id,i.channelId);if(!closer(i.member,t.kind))return reply(i,'Seu cargo não pode assumir este atendimento.');
    if(t.claimed_by&&t.claimed_by!==i.user.id)return reply(i,'Este atendimento já foi assumido por outra pessoa.');
    db.run('UPDATE tickets SET claimed_by=? WHERE id=?',i.user.id,id);
    if(t.header_id)await i.channel.messages.edit(t.header_id,ticketHeader({...t,claimed_by:i.user.id}));
    const sent=await dm(t.user_id,`👤 Seu ticket #${id} foi assumido por <@${i.user.id}>. A equipe dará continuidade ao atendimento: https://discord.com/channels/${guild.id}/${t.channel_id}`);
    await reply(i,`Você assumiu o atendimento. ${sent?'O cidadão foi notificado no privado.':'Não foi possível enviar DM ao cidadão.'}`);
  });
}
async function notifyTicket(i,id) {
  await privateReply(i);const t=getTicket(id,i.channelId);
  if(!closer(i.member,t.kind))return reply(i,'Seu cargo não pode notificar neste atendimento.');
  const cooldown=db.setting('notify:'+id,0);
  if(Date.now()-cooldown<300000)return reply(i,'Aguarde 5 minutos entre notificações.');
  db.set('notify:'+id,Date.now());
  const sent=await dm(t.user_id,`A equipe do ${cfg.botName} aguarda sua resposta no ticket #${id}: https://discord.com/channels/${guild.id}/${t.channel_id}`);
  await reply(i,sent?'Jogador notificado.':'O jogador está com mensagens privadas fechadas.');
}
async function addTicketMember(i,id,memberId) {
  await privateReply(i);
  const t=getTicket(id,i.channelId);
  if(!closer(i.member,t.kind))return reply(i,'Seu cargo não pode gerenciar os participantes deste atendimento.');
  if(!/^\d{17,20}$/.test(memberId))return reply(i,'Informe um ID Discord válido.');
  if(memberId===t.user_id||memberId===client.user.id)return reply(i,'O solicitante e o bot não podem ser adicionados por esta ação.');
  const member=await guild.members.fetch(memberId).catch(()=>null);
  if(!member||member.user.bot)return reply(i,'Membro não encontrado ou inválido.');
  await i.channel.permissionOverwrites.edit(memberId,{ViewChannel:true,SendMessages:true,ReadMessageHistory:true,AttachFiles:true,EmbedLinks:true});
  await dm(memberId,`Você foi adicionado ao ticket #${id} do Avenida Brasil. Acesse: https://discord.com/channels/${guild.id}/${i.channelId}`);
  await i.channel.send({content:`➕ <@${memberId}> foi adicionado ao atendimento por <@${i.user.id}>.`,allowedMentions:{users:[memberId,i.user.id]}});
  await audit('Membro adicionado a ticket',{ticket:id,membro:memberId,responsavel:i.user.id,tipo:t.kind});
  return reply(i,`✅ <@${memberId}> foi adicionado ao ticket.`);
}
async function removeTicketMember(i,id,memberId) {
  await privateReply(i);
  const t=getTicket(id,i.channelId);
  if(!closer(i.member,t.kind))return reply(i,'Seu cargo não pode gerenciar os participantes deste atendimento.');
  if(!/^\d{17,20}$/.test(memberId))return reply(i,'Informe um ID Discord válido.');
  if(memberId===t.user_id||memberId===client.user.id)return reply(i,'Não é permitido remover o solicitante nem o bot.');
  await i.channel.permissionOverwrites.edit(memberId,{ViewChannel:false,SendMessages:false,ReadMessageHistory:false});
  await dm(memberId,`Seu acesso ao ticket #${id} do Avenida Brasil foi removido pela equipe.`);
  await i.channel.send({content:`➖ O acesso de <@${memberId}> foi removido por <@${i.user.id}>.`,allowedMentions:{users:[memberId,i.user.id]}});
  await audit('Membro removido de ticket',{ticket:id,membro:memberId,responsavel:i.user.id,tipo:t.kind});
  return reply(i,`✅ O acesso de <@${memberId}> foi removido.`);
}
async function addTicketNote(i,id,note) {
  await privateReply(i);
  const t=getTicket(id,i.channelId);
  if(!closer(i.member,t.kind))return reply(i,'Seu cargo não pode adicionar observações neste atendimento.');
  db.run('INSERT INTO ticket_notes(ticket_id,author_id,note,created_at) VALUES(?,?,?,?)',id,i.user.id,note,Date.now());
  await audit('Observação interna adicionada ao ticket',{ticket:id,autor:i.user.id,observacao:note});
  return reply(i,'✅ Observação interna salva no banco de dados e no registro de auditoria.');
}
async function requestClose(i,id) {
  const t=getTicket(id,i.channelId);
  if(!closer(i.member,t.kind))return reply(i,'Seu cargo não possui acesso para encerrar esta categoria de ticket.');
  await i.reply({content:'Confirma encerrar este ticket? O histórico será salvo antes de remover o canal.',
    components:[row(btn(`ticket:confirm:${id}`,'Confirmar encerramento',ButtonStyle.Danger),btn('ticket:cancel','Cancelar'))],flags:MessageFlags.Ephemeral});
}
const htmlEscape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const transcriptFieldLabel=(kind,key)=>ticketForms[kind]?.find(field=>field.id===key)?.label??({
  subject:'Assunto',details:'Descrição',gameId:'ID no FiveM',reason:'Motivo',proof:'Comprovantes / links',size:'Quantidade de integrantes'
}[key]??String(key).replace(/([A-Z])/g,' $1').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase()));
function transcriptEmbedText(value,index) {
  const data=typeof value?.toJSON==='function'?value.toJSON():value??{};
  const lines=[`EMBED ${index+1}`];
  if(data.author?.name)lines.push(`Autor: ${data.author.name}`);
  if(data.title)lines.push(`Título: ${data.title}`);
  if(data.description)lines.push(`Descrição: ${data.description}`);
  for(const field of data.fields??[])lines.push(`${field.name}: ${field.value}`);
  if(data.url)lines.push(`Link: ${data.url}`);
  if(data.image?.url)lines.push(`Imagem: ${data.image.url}`);
  if(data.thumbnail?.url)lines.push(`Miniatura: ${data.thumbnail.url}`);
  if(data.footer?.text)lines.push(`Rodapé: ${data.footer.text}`);
  if(data.timestamp)lines.push(`Data: ${new Date(data.timestamp).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}`);
  return lines.join('\n');
}
function transcriptEmbedHtml(value,index) {
  const data=typeof value?.toJSON==='function'?value.toJSON():value??{};
  const rawColor=Number(data.color??0xe31b23);
  const color=Number.isFinite(rawColor)?`#${Math.max(0,Math.min(0xffffff,rawColor)).toString(16).padStart(6,'0')}`:'#e31b23';
  const author=data.author?.name?`<div class="embed-author">${htmlEscape(data.author.name)}</div>`:'';
  const title=data.title?`<h3>${data.url&&/^https:\/\//i.test(data.url)?`<a href="${htmlEscape(data.url)}" target="_blank" rel="noopener noreferrer">${htmlEscape(data.title)}</a>`:htmlEscape(data.title)}</h3>`:'';
  const description=data.description?`<div class="embed-description">${htmlEscape(data.description).replace(/\r?\n/g,'<br>')}</div>`:'';
  const fields=(data.fields??[]).map(field=>`<div class="embed-field${field.inline?' inline':''}"><b>${htmlEscape(field.name)}</b><span>${htmlEscape(field.value).replace(/\r?\n/g,'<br>')}</span></div>`).join('');
  const image=data.image?.url&&/^https:\/\//i.test(data.image.url)?`<img class="embed-image" loading="lazy" src="${htmlEscape(data.image.url)}" alt="Imagem do embed">`:'';
  const thumb=data.thumbnail?.url&&/^https:\/\//i.test(data.thumbnail.url)?`<img class="embed-thumb" loading="lazy" src="${htmlEscape(data.thumbnail.url)}" alt="Miniatura do embed">`:'';
  const footer=data.footer?.text?`<div class="embed-footer">${htmlEscape(data.footer.text)}</div>`:'';
  const timestamp=data.timestamp?`<time>${htmlEscape(new Date(data.timestamp).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))}</time>`:'';
  return `<section class="discord-embed" style="--embed-color:${color}"><div class="embed-top">${thumb}<div>${author}${title}${description}</div></div>${fields?`<div class="embed-fields">${fields}</div>`:''}${image}${footer||timestamp?`<div class="embed-bottom">${footer}${timestamp}</div>`:''}</section>`;
}
async function saveTranscript(c,t) {
  fs.mkdirSync('data/transcripts',{recursive:true});
  const htmlFile=`data/transcripts/ticket-${t.id}.html`;
  const txtFile=`data/transcripts/ticket-${t.id}.txt`;
  const chunks=[];let before;
  while(true) {
    const batch=await c.messages.fetch({limit:100,...(before?{before}:{})});
    if(!batch.size)break;
    chunks.push([...batch.values()]);before=batch.last().id;
    if(batch.size<100)break;
  }
  const messages=chunks.reverse().flatMap(chunk=>chunk.reverse());
  const form=JSON.parse(t.form||'{}');
  const opened=new Date(t.created_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
  const closed=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
  const formLines=Object.entries(form).map(([key,value])=>`${transcriptFieldLabel(t.kind,key)}: ${String(value??'')}`);
  const lines=[`AVENIDA BRASIL • TICKET #${t.id} • ${types[t.kind]??t.kind}`,
    `Cidadão: ${t.user_id}`,`Atendente responsável: ${t.claimed_by??'Não assumido'}`,
    `Encerrado por: ${t.closed_by}`,`Motivo do encerramento: ${t.reason||'Não informado'}`,
    `Abertura: ${opened}`,`Encerramento: ${closed}`,'','FORMULÁRIO DO ATENDIMENTO',...(formLines.length?formLines:['Sem respostas.']),''];
  let attachmentCount=0;
  const cards=messages.map(message=>{
    const stamp=message.createdAt.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
    const author=message.member?.displayName??message.author.globalName??message.author.username;
    const attachmentEntries=[...message.attachments.values()];
    attachmentCount+=attachmentEntries.length;
    const attachmentHtml=attachmentEntries.map(file=>{
      const name=htmlEscape(file.name||'Anexo');const url=htmlEscape(file.url);
      const isImage=/^image\//i.test(file.contentType??'')||/\.(png|jpe?g|gif|webp)$/i.test(file.name??'');
      return `<div class="attachment"><a href="${url}" target="_blank" rel="noopener noreferrer">📎 ${name}</a>${isImage?`<a href="${url}" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="${url}" alt="${name}"></a>`:''}</div>`;
    }).join('');
    const embedHtml=message.embeds.map((embed,index)=>transcriptEmbedHtml(embed,index)).join('');
    lines.push(`[${message.createdAt.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}] ${author} • Discord ${message.author.id}`);
    if(message.content)lines.push(message.content);
    else if(!attachmentEntries.length&&!message.embeds.length)lines.push('[Mensagem sem texto]');
    for(const file of attachmentEntries)lines.push(`Anexo: ${file.name||'arquivo'} — ${file.url}`);
    for(let index=0;index<message.embeds.length;index++)lines.push(transcriptEmbedText(message.embeds[index],index));
    lines.push('');
    return `<article class="message"><header><strong>${htmlEscape(author)}</strong><span>${htmlEscape(message.author.tag??message.author.id)}</span><time>${htmlEscape(stamp)}</time></header><div class="content">${htmlEscape(message.content||'').replace(/\r?\n/g,'<br>')||'<em>Mensagem sem texto</em>'}</div>${attachmentHtml}${embedHtml}</article>`;
  }).join('\n');
  const formHtml=Object.entries(form).map(([key,value])=>`<div class="field"><b>${htmlEscape(transcriptFieldLabel(t.kind,key))}</b><span>${htmlEscape(value)}</span></div>`).join('');
  const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Transcript • Ticket #${t.id} • Avenida Brasil</title><style>
  :root{color-scheme:light dark;--bg:#101319;--panel:#191f29;--line:#303947;--text:#edf2f7;--muted:#aab5c2;--accent:#e31b23}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 Inter,system-ui,Segoe UI,Arial,sans-serif}.wrap{max-width:980px;margin:36px auto;padding:0 18px}.hero,.message,.metadata{background:var(--panel);border:1px solid var(--line);border-radius:14px}.hero{padding:24px;border-top:4px solid var(--accent)}h1{margin:0 0 6px;font-size:25px}.sub,.muted{color:var(--muted)}.metadata{padding:18px;margin:16px 0}.field{display:grid;grid-template-columns:180px 1fr;gap:12px;padding:6px 0;border-bottom:1px solid var(--line)}.field:last-child{border:0}.messages{display:grid;gap:12px}.message{padding:16px}.message header{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}.message header span,.message time{color:var(--muted);font-size:12px}.message time{margin-left:auto}.content{overflow-wrap:anywhere}.attachment{margin-top:10px}.attachment a{color:#83b8ff;overflow-wrap:anywhere}.attachment img{display:block;max-width:min(100%,560px);max-height:420px;object-fit:contain;margin-top:8px;border-radius:8px}.discord-embed{border-left:4px solid var(--embed-color);background:#111923;border-radius:8px;padding:12px;margin-top:12px;max-width:720px}.embed-top{display:flex;gap:12px}.embed-thumb{width:76px;height:76px;object-fit:cover;border-radius:6px}.embed-author,.embed-footer{color:var(--muted);font-size:12px}.discord-embed h3{font-size:16px;margin:2px 0 7px}.discord-embed a{color:#83b8ff}.embed-description{overflow-wrap:anywhere}.embed-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-top:12px}.embed-field{display:grid;gap:3px}.embed-field b{font-size:12px;color:var(--muted)}.embed-image{display:block;max-width:100%;max-height:420px;object-fit:contain;margin-top:12px;border-radius:6px}.embed-bottom{display:flex;justify-content:space-between;gap:12px;margin-top:12px}.embed-bottom time{font-size:11px}.footer{margin:22px 0;color:var(--muted);font-size:12px;text-align:center}@media(max-width:600px){.field{grid-template-columns:1fr;gap:2px}.message time{margin-left:0;width:100%}}
  </style></head><body><main class="wrap"><section class="hero"><h1>Transcript • Ticket #${t.id}</h1><div class="sub">${htmlEscape(types[t.kind]??t.kind)} — Avenida Brasil</div></section><section class="metadata"><div class="field"><b>Cidadão</b><span>${htmlEscape(t.user_id)}</span></div><div class="field"><b>Atendente responsável</b><span>${htmlEscape(t.claimed_by??'Não assumido')}</span></div><div class="field"><b>Encerrado por</b><span>${htmlEscape(t.closed_by)}</span></div><div class="field"><b>Abertura</b><span>${htmlEscape(opened)}</span></div><div class="field"><b>Encerramento</b><span>${htmlEscape(closed)}</span></div><div class="field"><b>Motivo do encerramento</b><span>${htmlEscape(t.reason||'Não informado')}</span></div>${formHtml}</section><section class="messages">${cards}</section><div class="footer">Avenida Brasil • Histórico de atendimento • ${messages.length} mensagem(ns)</div></main></body></html>`;
  fs.writeFileSync(htmlFile,html,'utf8');
  fs.writeFileSync(txtFile,lines.join('\n'),'utf8');
  return {htmlFile,txtFile,messageCount:messages.length,attachmentCount};
}
async function dmTranscript(user,text,file) {
  try {
    const target=await client.users.fetch(user);
    await target.send({content:text,files:[new AttachmentBuilder(file,{name:path.basename(file)})],allowedMentions:{parse:[]}});
    return true;
  } catch(error) {
    if(![50007,10013].includes(error.code))errorLog(error,'envio de transcript privado');
    return false;
  }
}
async function closeTicket(i,id,reason) {
  await privateReply(i);
  await locks.run('ticket:'+id,async()=>{
    const t=getTicket(id,i.channelId);
    if(!closer(i.member,t.kind))return reply(i,'Sem permissão para encerrar este atendimento.');
    db.run("UPDATE tickets SET status='closing',closed_by=?,reason=? WHERE id=?",i.user.id,reason,id);
    await reply(i,'Gerando o histórico e encerrando o atendimento. O canal será excluído; se a DM estiver bloqueada, o envio ao cidadão será ignorado.');

    const c=await channel(t.channel_id);
    let transcript;
    try {
      await c.permissionOverwrites.edit(t.user_id,{SendMessages:false},{type:1});
      // Gerar e persistir o transcript é a etapa obrigatória antes de excluir o canal.
      transcript=await heavy.run(()=>saveTranscript(c,{...t,closed_by:i.user.id,reason}));
      db.run('UPDATE tickets SET transcript=? WHERE id=?',transcript.htmlFile,id);
    } catch(error) {
      db.run("UPDATE tickets SET status='open' WHERE id=?",id);
      try { await c.permissionOverwrites.edit(t.user_id,{SendMessages:true},{type:1}); } catch {}
      throw error;
    }

    const summary=base(cfg,`🎫 Ticket #${id} • Atendimento encerrado`,
      `**Categoria:** ${types[t.kind]}\n**Cidadão:** <@${t.user_id}>\n**Atendente:** ${t.claimed_by?'<@'+t.claimed_by+'>':'Não assumido'}\n**Encerrado por:** <@${i.user.id}>\n**Mensagens registradas:** ${transcript.messageCount}\n**Motivo:** ${reason||'Não informado'}`)
      .setColor('#344054').setFooter({text:'Avenida Brasil • Histórico de atendimento'}).setTimestamp(new Date());

    // O histórico da equipe é tentado primeiro, mas uma falha no canal de logs
    // não mantém o ticket aberto nem cria uma cópia pública no próprio ticket.
    const restrictedHistory=isRestrictedTicketHistory(t.kind);
    const historyId=restrictedHistory?cfg.channels.logs:cfg.channels.ticketHistory;
    let logMessage=null;
    const transcriptFiles=[];
    const htmlSize=fs.statSync(transcript.htmlFile).size;
    const txtSize=fs.statSync(transcript.txtFile).size;
    if(htmlSize<7_500_000)transcriptFiles.push(new AttachmentBuilder(transcript.htmlFile,{name:path.basename(transcript.htmlFile)}));
    if(txtSize<7_500_000)transcriptFiles.push(new AttachmentBuilder(transcript.txtFile,{name:path.basename(transcript.txtFile)}));
    try {
      const logTarget=await channel(historyId);
      logMessage=await logTarget.send({embeds:[summary],files:transcriptFiles,allowedMentions:{parse:[]}});
      db.run('UPDATE tickets SET log_id=? WHERE id=?',logMessage.id,id);
    } catch(error) {
      errorLog(error,`salvar transcript do ticket #${id} no canal de logs`);
      // Os arquivos permanecem na pasta persistente data/transcripts.
    }

    // DM é tentativa única. Se falhar, não há fallback no ticket: o canal será excluído.
    const userFile=htmlSize<7_500_000?transcript.htmlFile:txtSize<7_500_000?transcript.txtFile:null;
    const format=userFile===transcript.htmlFile?'HTML (abre no navegador)':'TXT';
    const delivered=userFile?await dmTranscript(t.user_id,
      `Seu atendimento #${id} foi encerrado. O transcript ${format} está anexado a esta mensagem.`,userFile):false;

    db.run("UPDATE tickets SET status='closed',closed_at=? WHERE id=?",Date.now(),id);
    if(delivered) {
      const ratingComponents=[row(...[1,2,3,4,5].map(n=>btn(`rating:${id}:${n}`,`${n} ⭐`)))];
      await dm(t.user_id,`Seu ticket #${id} foi encerrado. Como foi seu atendimento?`,ratingComponents);
    }

    try {
      await c.delete('Ticket encerrado; transcript preservado nos dados locais e no canal de logs quando disponível.');
    } catch(deleteError) {
      errorLog(deleteError,`excluir canal do ticket #${id}`);
      // Sem permissão de exclusão, ao menos retira o cidadão e impede novas mensagens.
      try {
        await c.permissionOverwrites.edit(t.user_id,{ViewChannel:false,SendMessages:false},{type:1});
        await c.setName(`encerrado-${id}`.slice(0,100));
      } catch(permissionError) { errorLog(permissionError,`restringir canal encerrado #${id}`); }
    }
    await audit('Ticket encerrado',{ticket:id,tipo:t.kind,jogador:t.user_id,atendente:t.claimed_by,encerradoPor:i.user.id,transcript:transcript.htmlFile,dmTranscript:delivered,logPublicado:Boolean(logMessage)});
  });
}
// ---------------- Panels / configuration ----------------
const httpUrl=(value,httpsOnly=true)=>parseHttpUrl(value,{httpsOnly,label:'URL'});
async function imageAttachment(attachment,label) {
  if(!attachment)return null;
  if(attachment.size>5*1024*1024)throw Error('A imagem deve ter até 5 MB.');
  const ext=path.extname(attachment.name).toLowerCase();
  if(!['.png','.jpg','.jpeg','.gif','.webp'].includes(ext))throw Error('Use PNG, JPG, GIF ou WEBP.');
  const url=parseHttpUrl(attachment.url,{httpsOnly:true,label:'Link do anexo'});
  if(!url)throw Error('Não foi possível identificar o link do anexo enviado.');
  const parsedUrl=new URL(url);
  if(!['cdn.discordapp.com','media.discordapp.net'].includes(parsedUrl.hostname))throw Error('Use um anexo enviado pelo Discord.');
  const response=await fetch(parsedUrl,{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Falha ao baixar a imagem do Discord.');
  const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>5*1024*1024)throw Error('Imagem grande demais.');
  fs.mkdirSync('data/assets',{recursive:true});const filename=`data/assets/${label}-${Date.now()}${ext}`;
  fs.writeFileSync(filename,bytes);return filename;
}
const hierarchyRoleOrder=[
  ['director','Diretor'],['coordinator','Coordenador'],['supervisor','Supervisor'],
  ['admin','Administrador'],['moderator','Moderador'],['support','Suporte'],['apprentice','Aprendiz']
];
async function hierarchyPanelPayload(spec={}) {
  const members=await guild.members.fetch();
  const embed=base(cfg,spec.title||'🏛️ Hierarquia da Staff • Avenida Brasil',
    spec.text||'Cargos e membros sincronizados diretamente com a estrutura atual do Discord.');
  for(const [key,label] of hierarchyRoleOrder) {
    const id=cfg.roles?.[key];
    if(!id) {
      embed.addFields({name:label,value:'⚠️ ID do cargo ainda não configurado.'});
      continue;
    }
    const role=guild.roles.cache.get(id);
    if(!role) {
      embed.addFields({name:label,value:`⚠️ O cargo configurado (${id}) não foi encontrado no servidor.`});
      continue;
    }
    const assigned=[...members.values()].filter(m=>!m.user.bot&&m.roles.cache.has(id));
    const names=assigned.slice(0,25).map(m=>`• <@${m.id}>`).join('\n');
    const tail=assigned.length>25?`\n… e mais ${assigned.length-25} membro(s).`:'';
    embed.addFields({name:`${label} • ${role.name} (${assigned.length})`,value:(names||'Nenhum membro neste cargo.')+tail});
  }
  embed.setFooter({text:'Avenida Brasil • Sincronizado com os cargos do Discord'});
  return {embeds:[embed],components:[],allowedMentions:{parse:[]}};
}
async function resolvedPanelPayload(kind,spec,liveConnection=connection) {
  const renderer=client.avenidaPanelRenderers?.get(kind);
  if(renderer) {
    const rendered=await renderer(spec,cfg,liveConnection);
    const first=rendered?.embeds?.[0];
    if(first) {
      if(spec?.title)first.setTitle(spec.title);
      if(spec?.text)first.setDescription(spec.text);
      if(spec?.color)first.setColor(spec.color);
      if(spec?.footer)first.setFooter({text:spec.footer});
    }
    return rendered;
  }
  if(kind==='hierarchy')return hierarchyPanelPayload(spec);
  if(kind==='staff-ponto') return {embeds:[base(cfg,'⏱️ Bate-ponto da Staff',`Registre o início e o encerramento do expediente no painel.\nA consulta de horas e o ranking são atualizados pelo sistema de ponto.`)],components:[row(btn('staffponto:start','▶️ Iniciar ponto',ButtonStyle.Success),btn('staffponto:end','⏹️ Encerrar ponto',ButtonStyle.Danger))],allowedMentions:{parse:[]}};
  if(kind==='status-bot') return {embeds:[base(cfg,'🤖 Status do bot',`Conexão: ${client.isReady()?'🟢 Online':'🔴 Offline'}
Ping: ${client.ws.ping>=0?client.ws.ping+' ms':'indisponível'}
Membros: ${guild?.memberCount??'indisponível'}
Tickets abertos: ${db.get("SELECT COUNT(*) n FROM tickets WHERE status='open'").n}`)],components:[],allowedMentions:{parse:[]}};
  return panelPayload(kind,cfg,spec,liveConnection);
}
async function updatePanel(p, specOverride=null) {
  const c=await channel(p.channel_id);const m=await c.messages.fetch(p.message_id);
  const spec=specOverride ?? JSON.parse(p.spec);
  return m.edit({...await resolvedPanelPayload(p.kind,spec,connection),attachments:[]});
}
async function publishPanel(kind,channelId,force=false,specOverride={}) {
  return locks.run('panel:'+kind+':'+channelId,async()=>{
    const existing=kind==='personalizado'?null:db.get('SELECT * FROM panels WHERE kind=? AND channel_id=?',kind,channelId);
    if(existing) {
      try {await updatePanel(existing,specOverride); if(Object.keys(specOverride).length)db.run('UPDATE panels SET spec=? WHERE id=?',JSON.stringify(specOverride),existing.id);return existing.id;}catch(error){if(error.code!==10008)throw error;}
    }
    const c=await channel(channelId);const spec={...specOverride};
    if(kind==='allowlist'&&cfg.defaultBanner)spec.imagePath=cfg.defaultBanner;
    if(['conexao','regras'].includes(kind)&&cfg.defaultLogo)spec.thumbPath=cfg.defaultLogo;
    const message=await c.send(await resolvedPanelPayload(kind,spec,connection));
    if(existing) {db.run('UPDATE panels SET message_id=? WHERE id=?',message.id,existing.id);return existing.id;}
    return Number(db.run('INSERT INTO panels(kind,channel_id,message_id,spec) VALUES(?,?,?,?)',kind,channelId,message.id,JSON.stringify(spec)).lastInsertRowid);
  });
}
// A central de painéis agora é não destrutiva: não apaga mensagens antigas,
// não remove registros e não limpa IDs automaticamente. Painéis existentes
// permanecem disponíveis para edição manual pelo comando /painel.
async function cleanupLegacyPanels() {
  return { removed: 0, skipped: 0, preserved: true };
}

async function configure(i) {
  await privateReply(i);if(!director(i.member))return reply(i,'Somente Direção, Coordenação, Supervisão ou Administração podem configurar.');
  const next={...cfg};
  const name=i.options.getString('nome-cidade');if(name)next.cityName=name;
  const ip=i.options.getString('ip');if(ip!==null){if(ip!=='limpar'&&!/^[a-z0-9.\-:\[\]]{1,150}$/i.test(ip))throw Error('Informe apenas IP/domínio e porta.');next.serverAddress=ip==='limpar'?'':ip;}
  for(const [option,key,secure] of [['conectar','connectUrl',true],['consulta','statusEndpoint',false]]) {
    const value=i.options.getString(option);if(value!==null)next[key]=value==='limpar'?'':httpUrl(value,secure);
  }
  const cooldown=i.options.getInteger('nova-tentativa-minutos');if(cooldown!==null)next.reapplyMinutes=cooldown;
  const nextRR=i.options.getString('proximo-rr');if(nextRR!==null)next.nextRR=nextRR==='limpar'?'':nextRR;
  const logo=await imageAttachment(i.options.getAttachment('logo'),'logo');if(logo)next.defaultLogo=logo;
  const banner=await imageAttachment(i.options.getAttachment('banner'),'banner');if(banner)next.defaultBanner=banner;
  const serverBanner=await imageAttachment(i.options.getAttachment('banner-servidor'),'server-banner');if(serverBanner)next.serverBanner=serverBanner;
  cfg=next;db.set('config',cfg);
  let failed=0;
  for(const p of db.all('SELECT * FROM panels')) {
    const spec=JSON.parse(p.spec);
    if(logo&&['conexao','regras'].includes(p.kind))spec.thumbPath=logo;
    if(banner&&p.kind==='allowlist')spec.imagePath=banner;
    if(serverBanner&&p.kind==='conexao')spec.imagePath=serverBanner;
    try {await updatePanel({...p,spec:JSON.stringify(spec)});db.run('UPDATE panels SET spec=? WHERE id=?',JSON.stringify(spec),p.id);}
    catch(error){failed++;errorLog(error,'atualizar painel '+p.id);}
  }
  await audit('Configuração atualizada',{autor:i.user.id});
  await reply(i,`Configuração salva. ${failed?failed+' painéis não puderam ser atualizados; consulte os registros.':'Painéis atualizados.'}`);
}

// ---------------- Routing / background maintenance ----------------
let hierarchyRefreshTimer;
function scheduleHierarchyRefresh() {
  if(!healthy)return;
  if(hierarchyRefreshTimer)clearTimeout(hierarchyRefreshTimer);
  hierarchyRefreshTimer=setTimeout(async()=>{
    const panels=db.all("SELECT * FROM panels WHERE kind='hierarchy' ORDER BY id");
    for(const panel of panels)try{await updatePanel(panel);}catch(error){errorLog(error,'atualizar painel de hierarquia #'+panel.id);}
  },1800);
  hierarchyRefreshTimer.unref?.();
}
async function handle(i) {
  // Acknowledge menu role/channel selectors as the very first async action.
  // Discord expires component interactions after ~3 seconds; do not wait for
  // guild/member fetches, startup checks, or other feature handlers first.
  const isMenuPicker = Boolean(
    i.inGuild?.() &&
    (i.isChannelSelectMenu?.() || i.isRoleSelectMenu?.()) &&
    (i.customId?.startsWith('menu:selectchannel:') || i.customId?.startsWith('menu:selectrole:'))
  );
  if (isMenuPicker && !i.deferred && !i.replied) {
    try { await i.deferUpdate(); }
    catch (error) {
      errorLog(error, 'acknowledgement imediato do seletor /menu');
      return;
    }
  }
  if(!i.inGuild()) {
    if(i.customId?.startsWith('rating-comment:')||i.customId?.startsWith('rating-comment-submit:')) {
      const handled=await extended.handle(i);if(handled)return;
    }
    if(i.isButton()&&i.customId.startsWith('rating:'))return rate(i);
    return reply(i,'Use este comando no servidor da cidade.');
  }
  if(i.guildId!==guildId)return reply(i,'Este bot está configurado para outro servidor.');
  // These component namespaces are owned by modules installed from index.js.
  // Do not acknowledge them here; a second listener would otherwise race the
  // module handler, especially while the core bot is still starting.
  if(isDelegatedCustomId(i.customId))return;
  if(!healthy)return reply(i,'O bot está preparando o serviço. Aguarde alguns instantes.');
  // Allowlist answers are tied to the player's own session; they do not require a staff-role fetch.
  if(i.isModalSubmit()&&/^al:submit:\d+$/.test(i.customId))return submitAnswer(i,Number(i.customId.split(':')[2]));
  if(i.isButton()&&/^al:answer:\d+$/.test(i.customId))return answerButton(i,Number(i.customId.split(':')[2]));
  // Fetch current roles instead of trusting cached interaction permissions.
  i.member=await guild.members.fetch(i.user.id);
  if(i.isChatInputCommand())audit('Comando utilizado',{comando:i.commandName,usuario:i.user.id,canal:i.channelId,opcoes:i.options.data.map(o=>o.name)}).catch(error=>errorLog(error,'log de comando'));
  const extendedHandled=await extended.handle(i);if(extendedHandled)return;
  const adminHandled=await adminUi.handle(i);if(adminHandled)return;
  if(i.isChatInputCommand()) {
    const command=i.commandName;
    if(command==='aguardar-avaliacao') {
      await privateReply(i);
      const a=db.get('SELECT id,status,reason FROM applications WHERE user_id=? ORDER BY id DESC LIMIT 1',i.user.id);
      return reply(i,a?`Allowlist #${a.id}: **${({pending:'aguardando avaliação',reviewing:'em avaliação',processing:'decisão em processamento',approved:'aprovada',rejected:'reprovada'})[a.status]}**.`+(a.reason?'\nMotivo/observação: '+a.reason:''):'Você ainda não enviou uma allowlist completa.');
    }
    if(command==='aprovar') {
      const target=i.options.getUser('usuario');
      const observation=i.options.getString('observacao')?.trim()||'';
      return finalApprove(i,target,observation);
    }
    if(command==='reprovar') {
      const target=i.options.getUser('usuario');
      const application=db.get("SELECT * FROM applications WHERE user_id=? AND status IN ('pending','reviewing') ORDER BY id DESC LIMIT 1",target.id);
      if(!application)return reply(i,'Esse jogador não possui inscrição aguardando avaliação.');
      const reason=i.options.getString('motivo')?.trim()||'';
      return decide(i,application.id,false,reason);
    }
    if(command==='alinhamento') {
      await privateReply(i);
      if(!staffMember(i.member))return reply(i,'Somente membros autorizados da staff podem iniciar um alinhamento.');
      const citizen=i.options.getUser('cidadao');
      const gameId=i.options.getString('id-fivem').trim();
      const reason=i.options.getString('motivo').trim();
      if(citizen.bot)return reply(i,'Não é possível intimar um bot.');
      const pending=db.get("SELECT id FROM alignments WHERE user_id=? AND status='pending' ORDER BY id DESC LIMIT 1",citizen.id);
      if(pending)return reply(i,`Este cidadão já possui um alinhamento pendente (#${pending.id}).`);
      const now=Date.now();
      const id=Number(db.run("INSERT INTO alignments(user_id,game_id,reason,created_by,created_at,status) VALUES(?,?,?,?,?,'pending')",citizen.id,gameId,reason,i.user.id,now).lastInsertRowid);
      const sent=await dm(citizen.id,`📣 **INTIMAÇÃO PARA ALINHAMENTO — ${cfg.cityName}**\n\nVocê foi intimado a comparecer à call de suporte para alinhamento.\n**ID no FiveM:** ${gameId}\n**Motivo:** ${reason}\n**Responsável:** <@${i.user.id}>\n**Registro:** #${id} • <t:${Math.floor(now/1000)}:F>\n\nA equipe fará manualmente os procedimentos de whitelist. Aguarde a orientação da staff e não tente entrar até receber a liberação.`);
      await moderationAudit('Alinhamento iniciado',{alinhamento:id,jogador:citizen.id,idFiveM:gameId,motivo:reason,responsavel:i.user.id,dmEnviada:sent});
      return reply(i,`✅ Alinhamento #${id} registrado para <@${citizen.id}>.\nNotificação privada: ${sent?'enviada':'não entregue (DM bloqueada)'}.\nA retirada da whitelist deve ser feita manualmente pela staff.`);
    }
    if(command==='retiraralinhamento') {
      await privateReply(i);
      if(!staffMember(i.member))return reply(i,'Somente membros autorizados da staff podem concluir um alinhamento.');
      const citizen=i.options.getUser('cidadao');
      const note=i.options.getString('observacao')?.trim()||'Whitelist restaurada manualmente pela staff.';
      const pending=db.get("SELECT * FROM alignments WHERE user_id=? AND status='pending' ORDER BY id DESC LIMIT 1",citizen.id);
      if(!pending)return reply(i,'Não existe alinhamento pendente para esse cidadão.');
      const now=Date.now();
      db.run("UPDATE alignments SET status='released',released_by=?,released_at=?,release_note=? WHERE id=? AND status='pending'",i.user.id,now,note,pending.id);
      const sent=await dm(citizen.id,`✅ **ALINHAMENTO CONCLUÍDO — ${cfg.cityName}**\n\nA staff registrou a conclusão do seu alinhamento e confirmou a restauração manual da sua whitelist. Você está liberado para retornar à cidade, respeitando as orientações da equipe.\n**ID no FiveM:** ${pending.game_id}\n**Responsável pela liberação:** <@${i.user.id}>\n**Registro:** #${pending.id} • <t:${Math.floor(now/1000)}:F>\n**Observação:** ${note}`);
      await moderationAudit('Alinhamento concluído',{alinhamento:pending.id,jogador:citizen.id,idFiveM:pending.game_id,responsavel:i.user.id,observacao:note,dmEnviada:sent});
      return reply(i,`✅ Alinhamento #${pending.id} marcado como concluído para <@${citizen.id}>. A staff deve executar este comando somente depois de restaurar manualmente a whitelist.\nNotificação privada: ${sent?'enviada':'não entregue (DM bloqueada)'}.`);
    }
    if(command==='diagnostico') {
      await privateReply(i);if(!reviewer(i.member))return reply(i,'Somente Direção, Coordenação, Supervisão ou Administração.');
      const problems=await diagnostic();
      return reply(i,(problems.length?'⚠️ '+problems.join('\n⚠️ '):'✅ Canais, cargos, privacidade e hierarquia conferidos.')+
        `\nAllowlists em andamento: ${sessions.size}\nNa fila: ${db.get("SELECT COUNT(*) n FROM applications WHERE status IN ('pending','reviewing','processing')").n}\nOperações pesadas: ${heavy.active} ativas / ${heavy.pending.length} aguardando`);
    }
    if(!director(i.member))return reply(i,'Somente a gestão (Direção, Coordenação, Supervisão ou Administração) pode publicar, editar ou configurar painéis e gerar backups.');
    if(command==='configurar')return configure(i);
    await privateReply(i);
    if(command==='backup') {const file=await backupProjectData();return reply(i,'Backup local concluído: '+path.basename(file));}
    return;
  }
  if(i.isStringSelectMenu()&&i.customId==='ticket:type') {
    const kind=i.values[0];const active=db.activeTicket(i.user.id);
    if(active)return reply(i,active.channel_id?`Você já tem um ticket em <#${active.channel_id}>.`:'Seu ticket está sendo criado.');
    if(!ticketForms[kind])return reply(i,'Tipo inválido.');
    return i.showModal(modal('ticket:create:'+kind,types[kind],ticketForms[kind]));
  }
  if(i.isModalSubmit()) {
    const [domain,action,value]=i.customId.split(':');
    if(domain==='passport'&&action==='submit')return submitPassport(i);
    if(domain==='passport'&&['released','reject'].includes(action))return decidePassport(i,Number(value),action==='released',i.fields.getTextInputValue('reason'));
    if(domain==='al'&&action==='submit')return submitAnswer(i,Number(value));
    if(domain==='ticket'&&action==='create')return createTicket(i,value);
    if(domain==='ticket'&&action==='final')return closeTicket(i,Number(value),i.fields.getTextInputValue('reason'));
    if(domain==='ticket'&&action==='add-member')return addTicketMember(i,Number(value),i.fields.getTextInputValue('member-id').trim());
    if(domain==='ticket'&&action==='remove-member')return removeTicketMember(i,Number(value),i.fields.getTextInputValue('member-id').trim());
    if(domain==='ticket'&&action==='note')return addTicketNote(i,Number(value),i.fields.getTextInputValue('note').trim());
    if(domain==='review'&&['approve','reject'].includes(action))return decide(i,Number(value),action==='approve',i.fields.getTextInputValue('reason'));
  }
  if(i.isButton()) {
    const [domain,action,value,page]=i.customId.split(':');
    if(domain==='passport') {
      if(action==='start') {
        const pending=db.get("SELECT id FROM releases WHERE user_id=? AND status='pending'",i.user.id);
        if(pending)return reply(i,`Sua solicitação #${pending.id} já está aguardando a equipe.`);
        return i.showModal(modal('passport:submit','Solicitar liberação do passaporte',[
          {id:'name',label:'Nome in-game do personagem',short:true,max:100},
          {id:'token',label:'Token de liberação exibido no jogo',short:true,max:200,placeholder:'Apenas o token do jogo; nunca token do bot'}]));
      }
      if(['released','reject'].includes(action)) {
        if(!reviewer(i.member))return reply(i,'Somente Direção, Coordenação, Supervisão ou Administração.');
        return i.showModal(modal(i.customId,action==='released'?'Liberar token na cidade':'Recusar solicitação',[
          {id:'reason',label:action==='released'?'Observação da liberação':'Motivo da recusa',max:1000}]));
      }
    }
    if(domain==='al'&&action==='start')return startAllowlist(i);
    if(domain==='al'&&action==='answer')return answerButton(i,Number(value));
    if(domain==='review') {
      if(!reviewer(i.member))return reply(i,'Somente Direção, Coordenação, Supervisão ou Administração podem avaliar.');
      if(action==='view')return viewAnswers(i,Number(value),Number(page));
      if(action==='claim')return claimApplication(i,Number(value));
      if(['approve','reject'].includes(action)) {
        const a=requireVisible(Number(value));
        if(a.claimed_by&&a.claimed_by!==i.user.id)return reply(i,'Esta candidatura está com outro avaliador.');
        return i.showModal(modal(i.customId,action==='approve'?'Aprovar allowlist':'Reprovar allowlist',[{id:'reason',label:'Motivo ou observação',max:1000}]));
      }
    }
    if(domain==='ticket') {
      if(action==='apply') {
        if(!ticketForms[value])return reply(i,'Tipo de atendimento inválido.');
        const active=db.activeTicket(i.user.id);
        if(active)return reply(i,active.channel_id?`Você já tem um ticket em <#${active.channel_id}>. Conclua o atendimento antes de abrir outro.`:'Seu atendimento já está sendo criado.');
        return i.showModal(modal('ticket:create:'+value,types[value],ticketForms[value]));
      }
      if(action==='claim')return claimTicket(i,Number(value));
      if(action==='notify')return notifyTicket(i,Number(value));
      if(action==='add'||action==='remove')return i.showModal(modal(`ticket:${action}-member:${value}`,action==='add'?'Adicionar membro ao ticket':'Remover membro do ticket',[
        {id:'member-id',label:'ID Discord do membro',short:true,max:20,placeholder:'17 a 20 dígitos'}]));
      if(action==='note')return i.showModal(modal(`ticket:note:${value}`,'Adicionar observação interna',[{id:'note',label:'Observação para a equipe',max:1000}]));
      if(action==='close')return requestClose(i,Number(value));
      if(action==='cancel')return i.update({content:'Encerramento cancelado.',components:[]});
      if(action==='confirm') {
        const t=getTicket(Number(value),i.channelId);if(!closer(i.member,t.kind))return reply(i,'Sem permissão.');
        return i.showModal(modal(`ticket:final:${value}`,'Encerrar ticket',[{id:'reason',label:'Motivo do encerramento',max:1000}]));
      }
    }
    if(domain==='rating')return rate(i);
  }
}
async function rate(i) {
  const [,rawId,rawRating]=i.customId.split(':');const id=Number(rawId),rating=Number(rawRating);
  const t=db.get('SELECT * FROM tickets WHERE id=?',id);
  if(!t||t.user_id!==i.user.id||t.status!=='closed'||![1,2,3,4,5].includes(rating))return reply(i,'Avaliação indisponível.');
  if(t.rating)return reply(i,'Você já avaliou este atendimento.');
  const updated=db.run('UPDATE tickets SET rating=? WHERE id=? AND rating IS NULL',rating,id);
  if(!updated.changes)return reply(i,'Você já avaliou este atendimento.');
  await i.deferUpdate();
  await extended.recordTicketRating(id,i.user.id,rating);
  await i.editReply({content:`Obrigado! Sua nota para o ticket #${id} foi ${rating}/5.`,components:[row(btn(`rating-comment:${id}`,'Adicionar comentário (opcional)'))]});
  await audit('Atendimento avaliado',{ticket:id,nota:rating});
}

async function connectionTick() {
  connection=null;
  if(cfg.serverAddress) {
    try {
      const root=(cfg.statusEndpoint||`http://${cfg.serverAddress}`).replace(/\/$/,'');
      const started=performance.now();
      const responses=await Promise.all([fetch(root+'/players.json',{signal:AbortSignal.timeout(5000)}),fetch(root+'/info.json',{signal:AbortSignal.timeout(5000)})]);
      if(responses.some(r=>!r.ok))throw Error('Consulta de status indisponível');
      const [players,info]=await Promise.all(responses.map(r=>r.json()));
      if(!Array.isArray(players))throw Error('Resposta de jogadores inválida');
      connection={online:true,checked:true,ping:Math.round(performance.now()-started),players:players.length,max:info.vars?.sv_maxClients??info.vars?.sv_maxclients??'—'};
    }catch{connection={online:false,checked:true};}
  }
  for(const p of db.all("SELECT * FROM panels WHERE kind='conexao'"))try{await updatePanel(p);}catch(error){errorLog(error,'painel de conexão');}
}
async function cleanExpired() {
  const expired=[...sessions.values()].filter(s=>Date.now()>=s.deadline);
  for(const s of expired)await locks.run('al-user:'+s.user,async()=>{
    if(sessions.get(s.user)===s&&Date.now()>=s.deadline)await deleteSession(s,true);
  });
  // Pointers left after a failed deletion contain no answers and are retried.
  for(const record of db.all('SELECT * FROM sessions')) {
    if(sessions.has(record.user_id))continue;
    if(record.channel_id)await deleteSession({user:record.user_id,channel:record.channel_id,answers:[]});
    else db.run('DELETE FROM sessions WHERE user_id=?',record.user_id);
  }
}
async function reminders() {
  const threshold=Date.now()-cfg.ticketReminderHours*3600000;
  for(const t of db.all("SELECT * FROM tickets WHERE status='open' AND last_at<? AND (reminded_at IS NULL OR reminded_at<last_at)",threshold)) {
    try {
      const c=await channel(t.channel_id);
      await c.send({content:`<@${t.user_id}>, este atendimento está sem atividade. Se ainda precisar de ajuda, responda aqui. Apenas a equipe pode encerrá-lo.`,allowedMentions:{users:[t.user_id]}});
      db.run('UPDATE tickets SET reminded_at=? WHERE id=?',Date.now(),t.id);
    }catch(error){errorLog(error,'aviso de inatividade');}
  }
}
function interval(name,ms,fn) {
  let active=false;
  const timer=setInterval(async()=>{if(active||shuttingDown)return;active=true;try{await fn();}catch(error){errorLog(error,name);}finally{active=false;}},ms);
  timer.unref();return timer;
}
async function reconcile() {
  for(const r of db.all("SELECT id FROM releases WHERE status='pending' AND message_id IS NULL"))await postRelease(r.id);
  // Answer bodies never survive a restart. Remove temporary channels and metadata.
  const known=new Set();
  for(const s of db.all('SELECT * FROM sessions')) {
    if(s.channel_id)known.add(s.channel_id);
    await deleteSession({user:s.user_id,channel:s.channel_id,answers:[]});
  }
  // Covers a crash between Discord channel creation and database pointer update.
  for(const c of guild.channels.cache.values()) {
    if(c.type===ChannelType.GuildText&&c.topic?.startsWith('avenida:allowlist:')&&!known.has(c.id))await c.delete('Limpeza de tentativa interrompida; nenhuma resposta parcial salva');
  }
  for(const t of db.all("SELECT * FROM tickets WHERE status IN ('creating','open','closing')")) {
    let c=t.channel_id?await guild.channels.fetch(t.channel_id).catch(e=>{if(e.code!==10003)throw e;return null;}):null;
    if(!c)c=guild.channels.cache.find(c=>c.topic===`avenida:ticket:${t.id}:${t.user_id}`);
    if(!c){db.run("UPDATE tickets SET status=? WHERE id=?",t.status==='closing'&&t.transcript?'closed':'missing',t.id);continue;}
    db.run("UPDATE tickets SET status='open',channel_id=? WHERE id=?",c.id,t.id);
    const ticketMember=await guild.members.fetch(t.user_id).catch(error=>{if([10007,10013].includes(error.code))return null;throw error;});
    if(ticketMember)await c.permissionOverwrites.edit(t.user_id,{SendMessages:true},{type:1}).catch(error=>{if(error.code!==10009)throw error;});
    if(!t.header_id) {
      const m=await c.send(ticketHeader({...t,status:'open',channel_id:c.id}));db.run('UPDATE tickets SET header_id=? WHERE id=?',m.id,t.id);
    }
  }
  for(const a of db.all("SELECT * FROM applications WHERE status='processing'")) {
    // Roles may have been partly applied before interruption; operator retries the decision.
    db.run("UPDATE applications SET status='reviewing' WHERE id=?",a.id);
  }
  // Recupera candidaturas salvas no banco cuja publicação no canal de análise falhou.
  for(const a of db.all("SELECT id FROM applications WHERE status IN ('pending','reviewing') AND (review_message_id IS NULL OR review_message_id='')")) {
    try { await postApplicationReview(a.id); }
    catch(error) { errorLog(error,`republicação da candidatura #${a.id} no canal de análise`); }
  }
  for(const a of db.all("SELECT id FROM applications WHERE status IN ('approved','rejected') AND (notified=0 OR logged=0)"))await deliverDecision(a.id);
}
async function prepareVisitorAllowlist() {
  const targetId=cfg.channels.allowlist;
  if(!/^\d{17,20}$/.test(String(targetId??''))) {
    console.info('[Allowlist] Painel público não iniciado: configure o canal allowlist pelo /menu.');
    return false;
  }
  if(!/^\d{17,20}$/.test(String(cfg.roles.visitor??''))) {
    console.info('[Allowlist] Permissão de visitante não aplicada: configure o cargo visitor pelo /menu.');
    return false;
  }
  const c=await channel(targetId);
  await c.permissionOverwrites.edit(cfg.roles.visitor,{ViewChannel:true,ReadMessageHistory:true}, {reason:'Visitantes precisam visualizar o painel público de allowlist'});
  return true;
}

async function preparePrivateAreas() {
  const historySharesLogs=cfg.channels.logs&&cfg.channels.logs===cfg.channels.ticketHistory;
  const manager=managementRoleIds(cfg.roles);
  for(const key of ['review','logs','ticketHistory','ticketCategory','allowlistCategory','moderationLogs','allowlistLogs','cityLogs']) {
    const id=cfg.channels[key];if(!/^\d{17,20}$/.test(String(id??'')))continue;
    // A channel accidentally shared with general logs always keeps the stricter policy.
    if(key==='ticketHistory'&&historySharesLogs)continue;
    const c=await guild.channels.fetch(id).catch(()=>null);
    if(!c?.permissionOverwrites)continue;
    let staff=manager;
    if(key==='logs')staff=generalLogRoleIds(cfg.roles);
    if(key==='ticketHistory'||key==='ticketCategory')staff=[...manager,...staffPointRoleIds(cfg.roles)];
    if(key==='moderationLogs')staff=[...manager,cfg.roles.moderator];
    if(key==='cityLogs')staff=manager;
    await c.permissionOverwrites.set([{id:guild.id,deny:[P.ViewChannel]},
      {id:client.user.id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.ManageChannels,P.ManageMessages,P.AttachFiles,P.EmbedLinks]},
      ...[...new Set(staff.filter(Boolean))].map(roleId=>({id:roleId,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles,P.EmbedLinks]}))],
      'Privacidade dos dados e atendimentos Avenida Brasil');
  }
  for(const [kind,id] of Object.entries(cfg.channels.ticketCategories??{})) {
    if(!/^\d{17,20}$/.test(String(id??'')))continue;
    const c=await guild.channels.fetch(id).catch(()=>null);if(!c?.permissionOverwrites)continue;
    const staff=ticketStaffRoleIds(kind,cfg.roles);
    await c.permissionOverwrites.set([{id:guild.id,deny:[P.ViewChannel]},
      {id:client.user.id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.ManageChannels,P.ManageMessages,P.AttachFiles,P.EmbedLinks]},
      ...staff.map(roleId=>({id:roleId,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles,P.EmbedLinks]}))],
      `Privacidade da categoria de tickets ${kind}`);
  }
  if(historySharesLogs)console.warn('[Privacidade] logs e ticketHistory compartilham o mesmo canal; acesso mantido no nível mais restrito.');
}

client.on(Events.InteractionCreate,i=>handle(i).catch(async error=>{
  errorLog(error,'interação');
  const text=error.code?'Não foi possível concluir. A equipe deve verificar /diagnostico e os registros.':error.message;
  try{await reply(i,'⚠️ '+text);}catch{}
}));
client.on(Events.GuildMemberAdd,async member=>{
  if(member.guild.id!==guildId)return;
  audit('Entrada de membro',{usuario:member.id,nome:member.user.tag??member.user.username,contaBot:member.user.bot}).catch(error=>errorLog(error,'log de entrada'));
  if(member.user.bot)return; // Contas de bot são registradas; self-bots não podem ser identificados com segurança pela API.
  try {
    await heavy.run(async()=>{
      const citizenRole=cfg.roles?.citizen;
      const visitorRole=cfg.roles?.visitor;
      if(visitorRole && (!citizenRole || !member.roles.cache.has(citizenRole))) {
        await member.roles.add(visitorRole,'Entrada na cidade');
      }
      // Boas-vindas só são enviadas no canal escolhido pelo administrador em /menu.
      // Sem configuração, não usa canais legados nem publica mensagens provisórias.
      await extended.welcomeMember(member);
    });
  }catch(error){errorLog(error,'entrada de membro');}
  scheduleHierarchyRefresh();
});
client.on(Events.GuildMemberRemove,member=>{if(member.guild.id===guildId)scheduleHierarchyRefresh();});
client.on(Events.GuildMemberUpdate,(before,after)=>{
  if(after.guild.id!==guildId)return;
  const oldRoles=[...before.roles.cache.keys()].sort().join(',');
  const newRoles=[...after.roles.cache.keys()].sort().join(',');
  if(oldRoles!==newRoles)scheduleHierarchyRefresh();
});
client.on(Events.MessageCreate,message=>{
  if(message.guildId!==guildId||message.author.bot)return;
  try{db.run("UPDATE tickets SET last_at=?,reminded_at=NULL WHERE channel_id=? AND status='open'",Date.now(),message.channelId);}catch(error){errorLog(error,'atividade de ticket');}
});
client.on(Events.Error,error=>errorLog(error,'cliente Discord'));
client.once(Events.ClientReady,async()=>{
  try {
    if(client.user.id==='1568802885540519986')throw Error('Este token pertence ao montador antigo. Use a NOVA aplicação Avenida Brasil.');
    guild=await client.guilds.fetch(guildId);
    await guild.channels.fetch();await guild.roles.fetch();
    if(process.argv.includes('--preparar')) {
      await preparePrivateAreas();
      const problems=await diagnostic();
      console.log(problems.length?'Permissões aplicadas; avisos: '+problems.join(' | '):'Permissões privadas aplicadas e verificadas.');
      client.destroy();db.db.close();return;
    }
    const problems=await diagnostic();
    if(problems.length)console.warn('[Diagnóstico] Pendências: '+problems.join(' | '));
    if(process.argv.includes('--diagnostico')) {
      console.log('Diagnóstico OK. Aplicação: '+client.user.username+' ('+client.user.id+'). Nenhum painel publicado.');
      client.destroy();db.db.close();return;
    }
    console.info(`[Painéis] Preservação ativa: nenhum painel existente será apagado automaticamente. Gerenciamento manual pelo /painel.`);
    await guild.commands.set(commands);
    await reconcile();
    try{await prepareVisitorAllowlist();}catch(error){errorLog(error,'permissão do canal de allowlist');}
    // Nenhum painel público é criado automaticamente. A publicação passa a ser feita exclusivamente pelo /painel.
    await backupProjectData();healthy=true;
    await extended.startSchedulers();
    const writeStatus=()=>fs.writeFileSync('data/status.json',JSON.stringify({
      online:healthy,updatedAt:new Date().toISOString(),platform:process.platform,
      pid:process.pid,bot:client.user.username,guild:guild.name,
      activeAllowlists:sessions.size,panels:db.get('SELECT COUNT(*) n FROM panels').n
    },null,2));
    writeStatus();interval('status local',30000,writeStatus);
    interval('expiração allowlist',3000,cleanExpired);
    interval('status conexão',120000,connectionTick);
    interval('avisos de ticket',60000,reminders);
    interval('backup',900000,backupProjectData);
    console.log(`Avenida Brasil conectado em ${guild.name}. PID ${process.pid}. Tickets, allowlist e painéis ativos.`);
  }catch(error){errorLog(error,'inicialização');console.error(error.message.replaceAll(token,'[TOKEN]'));client.destroy();process.exitCode=78;}
});
async function shutdown() {
  if(shuttingDown)return;shuttingDown=true;healthy=false;
  client.destroy();
  try {await extended.stopSchedulers();}catch{}
  try {renameWebhook?.close?.();}catch{}
  try {await db.backup('data/backups');}catch{}
  db.db.close();
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>shutdown().then(()=>process.exit(0)));
process.on('unhandledRejection',error=>{errorLog(error,'promessa não tratada');shutdown().finally(()=>process.exit(1));});
process.on('uncaughtException',error=>{errorLog(error,'erro não tratado');process.exit(1);});
if(!diagnosticMode) {
  if(!process.env.GAME_BRIDGE_KEY) {
    fs.writeFileSync('data/game-bridge-status.json',JSON.stringify({online:false,disabled:true,reason:'GAME_BRIDGE_KEY não configurada',at:new Date().toISOString()},null,2));
    console.info('[Ponte FiveM] Desativada por configuração; o bot Discord continuará normalmente.');
  } else {
    try {startGameBridge();}
    catch(error) {
      errorLog(error,'ponte FiveM');
      fs.writeFileSync('data/game-bridge-status.json',JSON.stringify({online:false,error:error?.code??error?.name??'Error',at:new Date().toISOString()},null,2));
      console.error('[Ponte FiveM] Integração indisponível; o bot Discord continuará iniciando.');
    }
  }
}
if(diagnosticMode){
  console.log('Diagnóstico isolado: nenhuma conexão Discord foi aberta e a instância de produção não foi interrompida.');
  client.destroy();db.db.close();
}else client.login(token).catch(error=>{errorLog(error,'login; confira token e os dois intents privilegiados');client.destroy();process.exitCode=78;});

export {client,createTicket};
