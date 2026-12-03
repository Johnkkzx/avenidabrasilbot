import {ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder,StringSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags} from 'discord.js';
import fs from 'node:fs';
import {Store} from './store.mjs';
import {canManageByRoles} from './core.mjs';
export const groups={CV:['Cidade de Deus','Barreira do Vasco','Jorge Turco','Corte 8'],TCP:['Para-Pedro','Pantanal','Acari','Serrinha'],ADA:['Vila Vintém','Batan','Fumace','Curral'],'Milícia':['Dois Irmãos','Catiri','Carobinha','KM32']};
const row=(...c)=>new ActionRowBuilder().addComponents(...c);
const button=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
export function canEdit(member,owner,roles,userId=member?.id??member?.user?.id){return canManageByRoles(member,userId,owner,[roles.director,roles.admin,roles.coordinator,roles.supervisor]);}
export function installCommunities(client,{guildId,getConfig,createTicket}) {
 const db=new Store('data/avenida.sqlite');
 db.db.exec("CREATE TABLE IF NOT EXISTS communities(id INTEGER PRIMARY KEY, faction TEXT NOT NULL,name TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'available',updated_by TEXT,updated_at INTEGER)");
 let n=0;for(const [faction,names]of Object.entries(groups))for(const name of names)db.run('INSERT OR IGNORE INTO communities(id,faction,name) VALUES(?,?,?)',++n,faction,name);
 // AVENIDA COMMUNITY CORTE8 V1 - preserve the community row, status and associations.
 db.run('UPDATE communities SET name=? WHERE faction=? AND name=?','Corte 8','CV','Castelar');
 let guild;let tail=Promise.resolve();
 const roles=()=>getConfig()?.roles??{};
 const serialize=fn=>{const job=tail.then(fn);tail=job.catch(()=>{});return job;};
 const list=()=>db.all('SELECT * FROM communities ORDER BY id');
 function payload(spec={}){
  const all=list();const e=new EmbedBuilder().setColor(spec.color||'#e31b23').setTitle(spec.title||'🏘️ Comunidades • Avenida Brasil')
   .setDescription(spec.text||'Confira a disponibilidade das comunidades. Para se candidatar, escolha uma disponível pelo botão abaixo. A aprovação é feita pela equipe.')
   .setFooter({text:spec.footer||'Avenida Brasil • 🟢 Disponível | 🔴 Assumida'});
  for(const faction of Object.keys(groups))e.addFields({name:faction,value:all.filter(c=>c.faction===faction).map(c=>`${c.status==='available'?'🟢':'🔴'} **${c.name}** — ${c.status==='available'?'Disponível':'Assumida'}`).join('\n')});
  return {embeds:[e],components:[row(button('community:edit','✏️ Editar comunidades'),button('community:apply','🏘️ Assumir comunidade',ButtonStyle.Primary))],allowedMentions:{parse:[]}};
 }
 async function refresh(){
  if(!guild)return false;
  const panels=db.all("SELECT * FROM panels WHERE kind=? ORDER BY id",'comunidades');
  let updated=0;
  for(const panel of panels){
   const channel=await guild.channels.fetch(panel.channel_id).catch(()=>null);
   if(!channel?.messages)continue;
   const message=await channel.messages.fetch(panel.message_id).catch(error=>{if(error.code===10008)return null;throw error;});
   if(message){await message.edit(payload(JSON.parse(panel.spec||'{}')));updated++;}
  }
  const all=list();
  fs.writeFileSync('data/communities-status.json',JSON.stringify({success:true,panelsUpdated:updated,count:all.length,available:all.filter(c=>c.status==='available').length,updatedAt:new Date().toISOString()},null,2));
  return updated>0;
 }
 async function respond(i,content){if(i.deferred||i.replied)return i.editReply({content,components:[]});return i.reply({content,flags:MessageFlags.Ephemeral});}
 client.avenidaPanelRenderers??=new Map();
 client.avenidaPanelRenderers.set('comunidades',spec=>payload(spec));

 async function handle(i){
  if(!i.customId?.startsWith('community:')||i.guildId!==guildId)return;
  if(!guild)return respond(i,'Painel sendo preparado. Tente em instantes.');
  if(!i.isButton()&&!i.isStringSelectMenu()&&!i.isModalSubmit())return;
  const [,action,rawId,value]=i.customId.split(':');
  if(['edit','select-edit','set'].includes(action)&&!canEdit(i.member,guild.ownerId,roles(),i.user.id))return respond(i,'Somente a gestão pode alterar comunidades.');
  if(action==='edit'||action==='apply'){
   const options=list().filter(c=>action==='edit'||c.status==='available');
   if(!options.length)return respond(i,'Não há comunidades disponíveis no momento.');
   return i.reply({content:action==='edit'?'Selecione a comunidade que deseja editar:':'Escolha uma comunidade disponível para se candidatar:',
    components:[row(new StringSelectMenuBuilder().setCustomId(action==='edit'?'community:select-edit':'community:select-apply').setPlaceholder('Escolha a comunidade').addOptions(options.map(c=>({label:c.name,value:String(c.id),description:`${c.faction} • ${c.status==='available'?'Disponível':'Assumida'}`}))))],flags:MessageFlags.Ephemeral});
  }
  if(action==='select-edit'){
   const c=db.get('SELECT * FROM communities WHERE id=?',Number(i.values[0]));if(!c)return respond(i,'Comunidade não encontrada.');
   return i.update({content:`**${c.faction} • ${c.name}**\nEscolha o novo status:`,components:[row(button(`community:set:${c.id}:available`,'🟢 Disponível',ButtonStyle.Success),button(`community:set:${c.id}:taken`,'🔴 Assumida',ButtonStyle.Danger))]});
  }
  if(action==='set'){
   await i.deferUpdate();return serialize(async()=>{
    if(!['available','taken'].includes(value))throw Error('Status inválido.');
    const c=db.get('SELECT * FROM communities WHERE id=?',Number(rawId));if(!c)throw Error('Comunidade não encontrada.');
    db.run('UPDATE communities SET status=?,updated_by=?,updated_at=? WHERE id=?',value,i.user.id,Date.now(),c.id);
    db.audit('Comunidade atualizada',{comunidade:c.name,status:value,autor:i.user.id});await refresh();
    await i.editReply({content:`✅ **${c.name}** marcada como **${value==='available'?'Disponível':'Assumida'}**.`,components:[]});
   });
  }
  if(action==='select-apply'){
   const c=db.get('SELECT * FROM communities WHERE id=?',Number(i.values[0]));if(!c||c.status!=='available')return respond(i,'Esta comunidade não está mais disponível.');
   const active=db.activeTicket(i.user.id);if(active)return respond(i,'Você já possui um ticket aberto. Finalize-o antes de abrir outro.');
   const input=(id,label,max,short=false,initial)=>{const f=new TextInputBuilder().setCustomId(id).setLabel(label).setMaxLength(max).setRequired(true).setStyle(short?TextInputStyle.Short:TextInputStyle.Paragraph);if(initial)f.setValue(initial);return row(f);};
   return i.showModal(new ModalBuilder().setCustomId(`community:submit:${c.id}`).setTitle('Candidatura de comunidade').addComponents(
    input('subject','Comunidade escolhida (mantenha o nome)',150,true,`${c.faction} • ${c.name}`),input('size','Quantidade de integrantes',50,true),input('details','Nome do grupo e sua proposta',2500)));
  }
  if(action==='submit'){
   const c=db.get('SELECT * FROM communities WHERE id=?',Number(rawId));if(!c||c.status!=='available')return respond(i,'Esta comunidade ficou assumida. Escolha outra disponível.');
   if(i.fields.getTextInputValue('subject')!==`${c.faction} • ${c.name}`)return respond(i,'Mantenha o nome da comunidade selecionada. Abra novamente o formulário.');
   return createTicket(i,'comunidade');
  }
 }
 client.on('interactionCreate',i=>handle(i).catch(async error=>{console.error('[Comunidades] '+(error.code??error.name));try{await respond(i,'Não foi possível concluir. Confira o painel ou procure a equipe.');}catch{}}));
 client.once('clientReady',async()=>{try{guild=await client.guilds.fetch(guildId);console.log('[Comunidades] Interações carregadas; publicação controlada pelo /painel.');}catch(e){console.error('[Comunidades] '+(e.code??e.name));}});
}
