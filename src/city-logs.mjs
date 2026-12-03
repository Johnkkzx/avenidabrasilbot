import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
import {backup} from 'node:sqlite';
import {ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder,StringSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags,AttachmentBuilder,PermissionFlagsBits as P} from 'discord.js';
import {cityLogs,kinds} from './city-log-store.mjs';
import {memberHasAnyRole} from './core.mjs';
const row=(...c)=>new ActionRowBuilder().addComponents(...c);
const button=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const safe=(v,n=700)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').replace(/([`*_~|>@])/g,'\\$1').slice(0,n);
const stamp=at=>`<t:${Math.floor(at/1000)}:F>`;
export function installCityLogs(client,{guildId,getConfig}){
 const db=cityLogs(),sessions=new Map();let guild;
 const roles=()=>getConfig()?.roles??{};
 const allowed=(member,userId)=>userId===guild?.ownerId||member?.id===guild?.ownerId||memberHasAnyRole(member,[roles().director,roles().admin,roles().coordinator,roles().supervisor]);
 const permitted=i=>allowed(i.member,i.user.id);
 const permittedCurrent=async i=>allowed(await guild.members.fetch({user:i.user.id,force:true}),i.user.id);
 const send=async(i,content)=>i.deferred||i.replied?i.editReply({content,embeds:[],components:[]}):i.reply({content,flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}});
 function modal(kind){return new ModalBuilder().setCustomId('citylog:search:'+kind).setTitle('Consultar logs da cidade').addComponents(
  row(new TextInputBuilder().setCustomId('player').setLabel('ID online ou CPF (ex.: 3 ou cpf:12345678901)').setStyle(TextInputStyle.Short).setMaxLength(60).setRequired(true)),
  ...(kind==='current'?[]:[row(new TextInputBuilder().setCustomId('hours').setLabel('Últimas quantas horas? De 1 até 720').setStyle(TextInputStyle.Short).setMaxLength(3).setValue('24').setRequired(true))]));}
 function line(event){
  const data=JSON.parse(event.data),details=[];
  if(data.author)details.push('Autor: '+safe(data.author));
  if(data.item)details.push('Item: '+safe(data.item)+' × '+safe(data.count));
  if(data.from)details.push('Origem: '+safe(data.from));if(data.to)details.push('Destino: '+safe(data.to));
  if(data.weapon!==undefined)details.push('Arma/hash: '+safe(data.weapon));
  if(data.confidence)details.push('Identificação: '+safe(data.confidence));
  if(data.account)details.push('Conta: '+safe(data.account));
  if(data.amount!==undefined)details.push('Valor: '+safe(data.amount));
  if(data.operation)details.push('Operação: '+safe(data.operation));
  if(data.reason)details.push('Motivo: '+safe(data.reason,200));
  if(data.resource)details.push('Recurso: '+safe(data.resource));
  if(data.status)details.push('Situação: '+safe(data.status));
  if(data.location)details.push('Local: '+safe(data.location));
  return (stamp(event.at)+'\n'+safe(event.summary,300)+(details.length?'\n'+details.join('\n'):'')).slice(0,1000);
 }
 function payload(state){
  const e=new EmbedBuilder().setColor('#e31b23').setTitle(state.kind==='current'?'🎒 Inventário atual':'📋 Consulta de logs • Avenida Brasil');
  e.setDescription(`**Personagem:** ${safe(state.player.name)}\n**Identificador:** ${safe(state.player.key)}${state.kind==='current'?'\n**Consultado:** '+stamp(state.at):'\n**Filtro:** '+safe(state.kind==='all'?'Histórico completo':kinds[state.kind])+' • últimas '+state.hours+' horas'}`);
  let total,pages;
  if(state.kind==='current'){
   total=state.items.length;pages=Math.max(1,Math.ceil(total/8));
   const items=state.items.slice(state.page*8,state.page*8+8);
   for(const item of items)e.addFields({name:`Slot ${safe(item.slot,5)} • ${safe(item.label||item.name,70)}`,value:`Quantidade: **${safe(item.count,12)}**${item.serial?'\nSérie: '+safe(item.serial,40):''}${item.ammo!==undefined?'\nMunição: '+safe(item.ammo,10):''}`});
   if(!items.length)e.addFields({name:'Itens',value:'Inventário vazio.'});
  }else{
   const found=db.search(state.player.key,state.kind,state.hours,state.cutoff,state.page);state.cutoff=found.cutoff;total=found.total;pages=Math.max(1,Math.ceil(total/6));
   for(const event of found.rows)e.addFields({name:(kinds[event.kind]??event.kind)+' • #'+event.seq,value:line(event)});
   if(!found.rows.length)e.addFields({name:'Nenhum registro',value:'Não há eventos capturados neste período. O histórico começa após a instalação da Central de Logs.'});
  }
  // Keep comfortably below Discord's 6000-character embed limit.
  let size=(e.data.title?.length??0)+(e.data.description?.length??0)+100;
  for(const field of e.data.fields??[]){if(size+field.name.length+field.value.length>5700)field.value=field.value.slice(0,Math.max(50,5700-size-field.name.length));size+=field.name.length+field.value.length;}
  e.setFooter({text:`Página ${state.page+1}/${pages} • ${total} ${state.kind==='current'?'itens':'registros'} • acesso reservado`});
  return {content:'',embeds:[e],components:[row(button(`citylog:page:${state.id}:${state.page-1}`,'◀ Anterior').setDisabled(state.page===0),button(`citylog:page:${state.id}:${state.page+1}`,'Próxima ▶').setDisabled(state.page+1>=pages),button(`citylog:export:${state.id}`,'📄 Exportar'))],allowedMentions:{parse:[]}};
 }
 function panelPayload(spec={}){
  const embed=new EmbedBuilder().setColor(spec.color||'#e31b23')
   .setTitle(spec.title||'📋 Central de Logs • Avenida Brasil')
   .setDescription(spec.text||'Consulte mortes, movimentações de itens, registros financeiros, conexões e inventário atual.\n\nInforme o ID de um jogador online ou um identificador permanente. Cada consulta é privada e auditada.\n\nO histórico começa a partir da instalação da Central de Logs e segue a política de retenção configurada.')
   .setFooter({text:spec.footer||'Avenida Brasil • Acesso reservado à gestão'});
  return {embeds:[embed],components:[row(button('citylog:open','🔎 Consultar registros',ButtonStyle.Primary))],allowedMentions:{parse:[]}};
 }
 client.avenidaPanelRenderers??=new Map();
 client.avenidaPanelRenderers.set('central-logs',spec=>panelPayload(spec));
 async function handle(i){
  if(!i.customId?.startsWith('citylog:')||i.guildId!==guildId)return;
  if(!guild)return send(i,'A Central de Logs está sendo preparada.');
  if(!permitted(i))return send(i,'Somente a gestão pode consultar os logs.');
  const [,action,arg,page]=i.customId.split(':');
  if(action==='open')return i.reply({content:'Escolha a consulta:',components:[row(new StringSelectMenuBuilder().setCustomId('citylog:type').setPlaceholder('Tipo de consulta').addOptions([{label:'Histórico completo',value:'all'},...Object.entries(kinds).map(([value,label])=>({label,value})),{label:'🎒 Inventário atual (jogador online)',value:'current'}]))],flags:MessageFlags.Ephemeral});
  if(action==='type'){
   const kind=i.values[0];if(!['all','current',...Object.keys(kinds)].includes(kind))return;return i.showModal(modal(kind));
  }
  if(action==='search'){
   if(!['all','current',...Object.keys(kinds)].includes(arg))return;
   await i.deferReply({flags:MessageFlags.Ephemeral});
   const player=db.resolve(i.fields.getTextInputValue('player'));
   const hours=arg==='current'?0:Number(i.fields.getTextInputValue('hours'));
   if(arg!=='current'&&(!Number.isInteger(hours)||hours<1||hours>720))throw Error('Informe um período entre 1 e 720 horas.');
   db.audit(i.user.id,player.key,arg,'consulta');
   const state={id:randomBytes(12).toString('hex'),owner:i.user.id,player,kind:arg,hours,page:0,expires:Date.now()+15*60000};
   if(arg==='current'){
    const result=await db.inventory(player);state.items=Array.isArray(result.items)?result.items:[];state.at=result.at??Date.now();
    if(!await permittedCurrent(i))return send(i,'Seu acesso à Central de Logs foi removido.');
   }
   sessions.set(state.id,state);return i.editReply(payload(state));
  }
  if(action==='page'||action==='export'){
   const state=sessions.get(arg);if(!state||state.owner!==i.user.id||state.expires<Date.now())return send(i,'Consulta expirada. Use Verificar logs novamente.');
   if(action==='page'){
    const target=Number(page);if(!Number.isSafeInteger(target)||target<0||target>100000)return;state.page=target;
    await i.deferUpdate();return i.editReply(payload(state));
   }
   await i.deferReply({flags:MessageFlags.Ephemeral});db.audit(i.user.id,state.player.key,state.kind,'exportacao');
   const records=state.kind==='current'?state.items:db.export(state.player.key,state.kind,state.hours,state.cutoff);
   const exportTime=new Date().toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'medium',timeZone:'America/Sao_Paulo'});
   const label=(key)=>({author:'Responsável',item:'Item',count:'Quantidade',from:'Origem',to:'Destino',weapon:'Arma / hash',confidence:'Identificação',account:'Conta',amount:'Valor',operation:'Operação',reason:'Motivo',resource:'Recurso',status:'Situação',location:'Local',serial:'Número de série',ammo:'Munição',slot:'Slot',name:'Nome',label:'Descrição',player:'Jogador',playerId:'ID do jogador',citizenid:'Identificador do personagem',source:'ID da sessão',target:'Destino',type:'Tipo de registro',action:'Ação',createdAt:'Data de criação',updatedAt:'Atualizado em',job:'Profissão',grade:'Cargo',vehicle:'Veículo',plate:'Placa',accountName:'Conta',balance:'Saldo',before:'Valor anterior',after:'Novo valor',reasonCode:'Código do motivo'}[key]??String(key).replace(/([A-Z])/g,' $1').replaceAll('_',' ').replaceAll('-', ' ').replace(/^./,c=>c.toUpperCase()));
   const prettyValue=(value)=>Array.isArray(value)?value.map(prettyValue).join(', '):value&&typeof value==='object'?Object.entries(value).map(([key,nested])=>`${label(key)}: ${prettyValue(nested)}`).join(' • '):String(value);
   const formatData=(data)=>Object.entries(data??{}).filter(([,value])=>value!==null&&value!==undefined&&value!=='').map(([key,value])=>`  ${label(key)}: ${prettyValue(value)}`).join('\n');
   const blocks=state.kind==='current'?records.map((item,index)=>`${index+1}. ${safe(item.label||item.name||'Item',100)}\n  Quantidade: ${safe(item.count,20)}${item.serial?'\n  Série: '+safe(item.serial,50):''}${item.ammo!==undefined?'\n  Munição: '+safe(item.ammo,20):''}`):records.map((record,index)=>{let data={};try{data=record.data?JSON.parse(record.data):{};}catch{};const when=new Date(record.at).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'medium',timeZone:'America/Sao_Paulo'});return `${index+1}. ${kinds[record.kind]??record.kind} • Registro #${record.seq}\n  Data: ${when}\n  Ação: ${safe(record.summary,350)}${formatData(data)?'\n'+formatData(data):''}`;});
   const report=[
    '══════════════════════════════════════════════════',
    '             AVENIDA BRASIL • CENTRAL DE LOGS',
    '══════════════════════════════════════════════════',
    `Personagem: ${state.player.name}`,
    `Identificador: ${state.player.key}`,
    `Consulta: ${state.kind==='current'?'Inventário atual':state.kind==='all'?'Histórico completo':kinds[state.kind]??state.kind}`,
    state.kind==='current'?`Consultado em: ${exportTime}`:`Período: últimas ${state.hours} horas`,
    `Exportado em: ${exportTime}`,
    `Total de registros: ${records.length}`,
    '──────────────────────────────────────────────────',
    blocks.length?blocks.join('\n\n'):'Nenhum registro encontrado.',
    '──────────────────────────────────────────────────',
    'Documento interno • Avenida Brasil'
   ].join('\n');
   if(Buffer.byteLength(report)>7*1024*1024)throw Error('Relatório grande demais. Selecione um período menor.');
   return i.editReply({content:'Relatório organizado e reservado à equipe.',files:[new AttachmentBuilder(Buffer.from(report,'utf8'),{name:'central-de-logs-avenida-'+state.id+'.txt'})],allowedMentions:{parse:[]}});
  }
 }
 client.on('interactionCreate',i=>handle(i).catch(async error=>{console.error('[Central de Logs] '+(error.code??error.name));try{await send(i,'⚠️ '+(error.code?'Não foi possível consultar. Confira os logs da VPS.':safe(error.message,400)));}catch{}}));
 client.once('clientReady',async()=>{try{guild=await client.guilds.fetch(guildId);await guild.roles.fetch();fs.writeFileSync('data/city-logs-status.json',JSON.stringify({online:true,ready:true,at:new Date().toISOString()},null,2));console.log('[Central de Logs] Interações carregadas; publicação controlada pelo /painel.');}catch(e){console.error('[Central de Logs] '+(e.code??e.message));fs.writeFileSync('data/city-logs-status.json',JSON.stringify({online:false,error:e.code??e.message,at:new Date().toISOString()}));}});
 setInterval(()=>{for(const [id,s]of sessions)if(s.expires<Date.now())sessions.delete(id);},60000).unref();
 let backing=false;
 setInterval(async()=>{if(backing)return;backing=true;try{db.cleanup();fs.mkdirSync('data/log-backups',{recursive:true});const file='data/log-backups/logs-'+new Date().toISOString().slice(0,10)+'.sqlite';await backup(db.db,file);}catch(e){console.error('[Central de Logs] Backup: '+(e.code??e.name));}finally{backing=false;}},86400000).unref();
}
