import fs from 'node:fs';
import {REST,Routes} from 'discord.js';
import {Store} from '../src/store.mjs';
import {panelPayload} from '../src/ui.mjs';
const file='data/allowlist-image-repair.json';
if(!fs.existsSync(file)||!JSON.parse(fs.readFileSync(file,'utf8')).success) {
 const db=new Store('data/avenida.sqlite');const result={success:false,panels:[]};
 try {
  const cfg={...JSON.parse(fs.readFileSync('config.json','utf8')),...db.setting('config',{})};
  const rest=new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
  for(const p of db.all('SELECT * FROM panels WHERE kind=?','allowlist')) {
   const payload=panelPayload('allowlist',cfg,JSON.parse(p.spec));
   const body={content:'',embeds:payload.embeds.map(e=>e.toJSON()),components:payload.components.map(c=>c.toJSON()),
     attachments:payload.files.map((f,index)=>({id:String(index),filename:f.name})),allowed_mentions:{parse:[]}};
   const files=payload.files.map(f=>({data:fs.readFileSync(f.attachment),name:f.name}));
   await rest.patch(Routes.channelMessage(p.channel_id,p.message_id),{body,files});
   const updated=await rest.get(Routes.channelMessage(p.channel_id,p.message_id));
   result.panels.push({id:p.id,messageId:p.message_id,embeds:updated.embeds.length,
     bottomImage:!!updated.embeds[0]?.image,buttons:updated.components.length,
     link:`https://discord.com/channels/${process.env.GUILD_ID}/${p.channel_id}/${p.message_id}`});
  }
  result.success=result.panels.length>0&&result.panels.every(p=>p.embeds===1&&p.bottomImage&&p.buttons===1);
 }catch(error){result.error=String(error.code??error.name);}
 finally{db.db.close();result.updatedAt=new Date().toISOString();fs.writeFileSync(file,JSON.stringify(result,null,2));}
}
