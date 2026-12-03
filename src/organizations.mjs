import {ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder,StringSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags} from 'discord.js';
import fs from 'node:fs';
import {Store} from './store.mjs';
import {canManageByRoles} from './core.mjs';
export const groups={
 'Polícia Militar do Estado do Rio de Janeiro':[
  'Secretário de Estado de Polícia Militar do Rio de Janeiro',
  'Comando de Operações Especiais | COE',
  'Batalhão de Polícia de Choque | BPChq',
  'Batalhão de Operações Policiais Especiais | BOPE',
  'Batalhão Tático de Motociclistas | BTM',
  'Grupamento Aeromóvel | GAM',
  'Comando de Policiamento Especializado | CPE',
  'Batalhão de Rondas Especiais e Controle de Multidão | RECOM',
  'Segundo Comando de Policiamento de Área | 2º CPA',
  'Quadragésimo Primeiro Batalhão de Polícia Militar | 41º BPM',
  'Operação Segurança Presente | SEG-PRE'
 ],
 'Polícia Civil do Estado do Rio de Janeiro':[
  'Secretário de Estado de Polícia Civil do Rio de Janeiro',
  'Divisão de Capturas e Polícia Interestadual | DC-POLINTER',
  'Delegacia de Repressão às Ações Criminosas Organizadas e de Inquéritos Especiais | DRACO-IE',
  'Delegacia de Repressão a Entorpecentes | DRE',
  'Delegacia de Roubos e Furtos de Automóveis | DRFA',
  'Delegacia de Roubos e Furtos de Cargas | DRFC',
  'Coordenadoria de Recursos Especiais | CORE'
 ],
 'Forças de Segurança Federal':['Polícia Federal | PF','Polícia Rodoviária Federal | PRF','Receita Federal | RF'],
 'Serviços Essenciais':['Unidade de Pronto Atendimento | UPA','Corpo de Bombeiros Militar do Estado do Rio de Janeiro | CBMERJ','Departamento de Trânsito do Estado do Rio de Janeiro | DETRAN-RJ']
};
const row=(...c)=>new ActionRowBuilder().addComponents(...c);
const button=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
export function canEdit(member,owner,roles,userId=member?.id??member?.user?.id){return canManageByRoles(member,userId,owner,[roles.director,roles.admin,roles.coordinator,roles.supervisor]);}
export function installOrganizations(client,{guildId,getConfig,createTicket}) {
 const db=new Store('data/avenida.sqlite');
 db.db.exec("CREATE TABLE IF NOT EXISTS organizations(id INTEGER PRIMARY KEY, faction TEXT NOT NULL,name TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'available',updated_by TEXT,updated_at INTEGER)");
 db.run("UPDATE panels SET kind='organizacoes' WHERE kind='organizações'");
 const desired=new Set(Object.entries(groups).flatMap(([faction,names])=>names.map(name=>`${faction}\u0000${name}`)));
 for(const item of db.all('SELECT id,faction,name FROM organizations'))if(!desired.has(`${item.faction}\u0000${item.name}`))db.run('DELETE FROM organizations WHERE id=?',item.id);
 let n=0;for(const [faction,names]of Object.entries(groups))for(const name of names)db.run('INSERT OR IGNORE INTO organizations(id,faction,name) VALUES(?,?,?)',++n,faction,name);
 let guild;let tail=Promise.resolve();
 const roles=()=>getConfig()?.roles??{};
 const serialize=fn=>{const job=tail.then(fn);tail=job.catch(()=>{});return job;};
 const list=()=>db.all('SELECT * FROM organizations ORDER BY id');
 function payload(spec={}){
  const all=list();const e=new EmbedBuilder().setColor(spec.color||'#e31b23').setTitle(spec.title||'🛡️ Organizações • Avenida Brasil')
   .setDescription(spec.text||'Confira a disponibilidade das organizações. Para se candidatar, escolha uma disponível pelo botão abaixo. A aprovação é feita pela equipe.')
   .setFooter({text:spec.footer||'Avenida Brasil • 🟢 Disponível | 🔴 Assumida'});
  for(const faction of Object.keys(groups))e.addFields({name:faction,value:all.filter(c=>c.faction===faction).map(c=>`${c.status==='available'?'🟢':'🔴'} **${c.name}** — ${c.status==='available'?'Disponível':'Assumida'}`).join('\n')});
  return {embeds:[e],components:[row(button('organization:edit','✏️ Editar organizações'),button('organization:apply','🛡️ Assumir organização',ButtonStyle.Primary))],allowedMentions:{parse:[]}};
 }
 async function refresh(){
  if(!guild)return false;
  const panels=db.all("SELECT * FROM panels WHERE kind=? ORDER BY id",'organizacoes');
  let updated=0;
  for(const panel of panels){
   const channel=await guild.channels.fetch(panel.channel_id).catch(()=>null);
   if(!channel?.messages)continue;
   const message=await channel.messages.fetch(panel.message_id).catch(error=>{if(error.code===10008)return null;throw error;});
   if(message){await message.edit(payload(JSON.parse(panel.spec||'{}')));updated++;}
  }
  const all=list();
  fs.writeFileSync('data/organizations-status.json',JSON.stringify({success:true,panelsUpdated:updated,count:all.length,available:all.filter(c=>c.status==='available').length,updatedAt:new Date().toISOString()},null,2));
  return updated>0;
 }
 async function respond(i,content){if(i.deferred||i.replied)return i.editReply({content,components:[]});return i.reply({content,flags:MessageFlags.Ephemeral});}
 client.avenidaPanelRenderers??=new Map();
 client.avenidaPanelRenderers.set('organizacoes',spec=>payload(spec));

 async function handle(i){
  if(!i.customId?.startsWith('organization:')||i.guildId!==guildId)return;
  if(!guild)return respond(i,'Painel sendo preparado. Tente em instantes.');
  if(!i.isButton()&&!i.isStringSelectMenu()&&!i.isModalSubmit())return;
  const [,action,rawId,value]=i.customId.split(':');
  if(['edit','select-edit','set'].includes(action)&&!canEdit(i.member,guild.ownerId,roles(),i.user.id))return respond(i,'Somente a gestão pode alterar organizações.');
  if(action==='edit'||action==='apply'){
   const options=list().filter(c=>action==='edit'||c.status==='available');
   if(!options.length)return respond(i,'Não há organizações disponíveis no momento.');
   return i.reply({content:action==='edit'?'Selecione a organização que deseja editar:':'Escolha uma organização disponível para se candidatar:',
    components:[row(new StringSelectMenuBuilder().setCustomId(action==='edit'?'organization:select-edit':'organization:select-apply').setPlaceholder('Escolha a organização').addOptions(options.map(c=>({label:c.name,value:String(c.id),description:`${c.faction} • ${c.status==='available'?'Disponível':'Assumida'}`}))))],flags:MessageFlags.Ephemeral});
  }
  if(action==='select-edit'){
   const c=db.get('SELECT * FROM organizations WHERE id=?',Number(i.values[0]));if(!c)return respond(i,'Organização não encontrada.');
   return i.update({content:`**${c.faction} • ${c.name}**\nEscolha o novo status:`,components:[row(button(`organization:set:${c.id}:available`,'🟢 Disponível',ButtonStyle.Success),button(`organization:set:${c.id}:taken`,'🔴 Assumida',ButtonStyle.Danger))]});
  }
  if(action==='set'){
   await i.deferUpdate();return serialize(async()=>{
    if(!['available','taken'].includes(value))throw Error('Status inválido.');
    const c=db.get('SELECT * FROM organizations WHERE id=?',Number(rawId));if(!c)throw Error('Organização não encontrada.');
    db.run('UPDATE organizations SET status=?,updated_by=?,updated_at=? WHERE id=?',value,i.user.id,Date.now(),c.id);
    db.audit('Organização atualizada',{organização:c.name,status:value,autor:i.user.id});await refresh();
    await i.editReply({content:`✅ **${c.name}** marcada como **${value==='available'?'Disponível':'Assumida'}**.`,components:[]});
   });
  }
  if(action==='select-apply'){
   const c=db.get('SELECT * FROM organizations WHERE id=?',Number(i.values[0]));if(!c||c.status!=='available')return respond(i,'Esta organização não está mais disponível.');
   const active=db.activeTicket(i.user.id);if(active)return respond(i,'Você já possui um ticket aberto. Finalize-o antes de abrir outro.');
   const input=(id,label,max,short=false,initial)=>{const f=new TextInputBuilder().setCustomId(id).setLabel(label).setMaxLength(max).setRequired(true).setStyle(short?TextInputStyle.Short:TextInputStyle.Paragraph);if(initial)f.setValue(initial);return row(f);};
   return i.showModal(new ModalBuilder().setCustomId(`organization:submit:${c.id}`).setTitle('Candidatura de organização').addComponents(
    input('subject','Organização escolhida (mantenha o nome)',150,true,`${c.faction} • ${c.name}`),input('size','Quantidade de integrantes',50,true),input('details','Nome do grupo e sua proposta',2500)));
  }
  if(action==='submit'){
   const c=db.get('SELECT * FROM organizations WHERE id=?',Number(rawId));if(!c||c.status!=='available')return respond(i,'Esta organização ficou assumida. Escolha outra disponível.');
   if(i.fields.getTextInputValue('subject')!==`${c.faction} • ${c.name}`)return respond(i,'Mantenha o nome da organização selecionada. Abra novamente o formulário.');
   return createTicket(i,'comunidade');
  }
 }
 client.on('interactionCreate',i=>handle(i).catch(async error=>{console.error('[Organizações] '+(error.code??error.name));try{await respond(i,'Não foi possível concluir. Confira o painel ou procure a equipe.');}catch{}}));
 client.once('clientReady',async()=>{try{guild=await client.guilds.fetch(guildId);console.log('[Organizações] Interações carregadas; publicação controlada pelo /painel.');}catch(e){console.error('[Organizações] '+(e.code??e.name));}});
}
