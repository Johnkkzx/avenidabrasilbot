import fs from 'node:fs';
import {REST,Routes} from 'discord.js';
import {Store} from '../src/store.mjs';
import {allowlistRecord} from '../src/ui.mjs';
const db=new Store('data/avenida.sqlite');
try {
 const cfg={...JSON.parse(fs.readFileSync('config.json','utf8')),...db.setting('config',{})};
 const rest=new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
 const me=await rest.get(Routes.user('@me'));
 const cache=new Map();
 async function label(id) {
  if(cache.has(id))return cache.get(id);
  const member=await rest.get(Routes.guildMember(process.env.GUILD_ID,id)).catch(()=>null);
  const user=member?.user??await rest.get(Routes.user(id)).catch(()=>null);
  const name=user?`${member?.nick??user.global_name??user.username} (@${user.username})`:'Usuário indisponível';
  cache.set(id,name);return name;
 }
 const messages=await rest.get(Routes.channelMessages(cfg.channels.logs),{query:new URLSearchParams({limit:'100'})});
 let count=0;
 for(const message of messages) {
  if(message.author.id!==me.id)continue;
  const embed=message.embeds[0];
  if(!['Allowlist aprovada','Allowlist reprovada'].includes(embed?.title)||!embed.description)continue;
  let details;try{details=JSON.parse(embed.description);}catch{continue;}
  if(!details.jogador||!details.avaliador)continue;
  const [player,evaluator]=await Promise.all([label(details.jogador),label(details.avaliador)]);
  await rest.patch(Routes.channelMessage(cfg.channels.logs,message.id),{body:{embeds:[allowlistRecord(cfg,embed.title,details,player,evaluator).toJSON()]}});
  count++;
 }
 console.log('Registros existentes atualizados: '+count);
 console.log('Allowlists em andamento: '+db.get('SELECT COUNT(*) n FROM sessions').n);
}finally{db.db.close();}
