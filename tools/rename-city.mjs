import fs from 'node:fs';
import {REST,Routes} from 'discord.js';
import {Store} from '../src/store.mjs';

const statusFile='data/city-brand-update.json';
const previous=fs.existsSync(statusFile)?JSON.parse(fs.readFileSync(statusFile,'utf8')):null;
if(!previous?.success) {
 const status={success:false,cityName:'Avenida Brasil',updatedAt:new Date().toISOString(),panelsChecked:0,panelsChanged:0,channelsChanged:0,remaining:[]};
 const db=new Store('data/avenida.sqlite');
 const pattern='\\brio[\\s_-]+de[\\s_-]+janeiro(?:[\\s_-]+brasil)?\\b';
 const replace=value=>typeof value==='string'?value.replace(new RegExp(pattern,'gi'),'Avenida Brasil'):value;
 const found=value=>new RegExp(pattern,'i').test(value??'');
 try {
   const defaults=JSON.parse(fs.readFileSync('config.json','utf8'));
   defaults.cityName='Avenida Brasil';
   fs.writeFileSync('config.json',JSON.stringify(defaults,null,2)+'\n');
   const saved=db.setting('config',{});db.set('config',{...saved,cityName:'Avenida Brasil'});
   const rest=new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
   const me=await rest.get(Routes.user('@me'));
   for(const panel of db.all('SELECT * FROM panels')) {
     const spec=JSON.parse(panel.spec);
     for(const key of ['title','text','footer','button'])if(typeof spec[key]==='string')spec[key]=replace(spec[key]);
     db.run('UPDATE panels SET spec=? WHERE id=?',JSON.stringify(spec),panel.id);
     let message;
     try{message=await rest.get(Routes.channelMessage(panel.channel_id,panel.message_id));}
     catch(error){if(error.code===10008||error.code===10003)continue;throw error;}
     if(message.author.id!==me.id)continue;
     status.panelsChecked++;
     const embeds=message.embeds.map(embed=>{
       const next={...embed,title:replace(embed.title),description:replace(embed.description)};
       if(embed.footer)next.footer={...embed.footer,text:replace(embed.footer.text)};
       if(embed.author)next.author={...embed.author,name:replace(embed.author.name)};
       if(embed.fields)next.fields=embed.fields.map(f=>({...f,name:replace(f.name),value:replace(f.value)}));
       return next;
     });
     const components=message.components.map(r=>({...r,components:r.components.map(c=>({...c,...(c.label?{label:replace(c.label)}:{})}))}));
     const content=replace(message.content);
     if(JSON.stringify(embeds)!==JSON.stringify(message.embeds)||JSON.stringify(components)!==JSON.stringify(message.components)||content!==message.content) {
       await rest.patch(Routes.channelMessage(panel.channel_id,panel.message_id),{body:{embeds,components,content,allowed_mentions:{parse:[]}}});
       status.panelsChanged++;
     }
     const verified=await rest.get(Routes.channelMessage(panel.channel_id,panel.message_id));
     if(found(JSON.stringify(verified.embeds))||found(verified.content))status.remaining.push(panel.id);
   }
   const channels=await rest.get(Routes.guildChannels(process.env.GUILD_ID));
   for(const channel of channels)if(found(channel.name)) {
     await rest.patch(Routes.channel(channel.id),{body:{name:replace(channel.name)}});status.channelsChanged++;
   }
   status.success=status.remaining.length===0;
   console.log('[Identidade] '+status.panelsChecked+' painéis conferidos; '+status.panelsChanged+' atualizados. Cidade: Avenida Brasil.');
 }catch(error){status.error=String(error.code??error.name);console.error('[Identidade] Atualização incompleta: '+status.error);}
 finally{db.db.close();fs.writeFileSync(statusFile,JSON.stringify(status,null,2));}
}
