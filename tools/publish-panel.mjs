// Publishes a requested panel without interrupting active player sessions.
import fs from 'node:fs';
import {REST,Routes} from 'discord.js';
import {Store} from '../src/store.mjs';
import {panelPayload} from '../src/ui.mjs';
const kind=process.argv[2];
if(!['booster','criadores','parcerias','loja','comandos'].includes(kind))throw Error('Tipo não autorizado para esta ferramenta.');
const db=new Store('data/avenida.sqlite');
try {
 const defaults=JSON.parse(fs.readFileSync('config.json','utf8'));
 const saved=db.setting('config',{});
 const cfg={...defaults,...saved,channels:{...defaults.channels,...saved.channels},guildId:process.env.GUILD_ID};
 const old=db.get('SELECT * FROM panels WHERE kind=? AND channel_id=?',kind,cfg.channels[kind]);
 const spec=old?JSON.parse(old.spec):{};
 if(process.argv.includes('--atualizar-beneficios'))delete spec.text;
 const payload=panelPayload(kind,cfg,spec);
 // Save defaults in spec so the current running process can edit this panel
 // even before the next restart loads the newly added kind.
 if(!old||process.argv.includes('--atualizar-beneficios')){spec.title=payload.embeds[0].data.title;spec.text=payload.embeds[0].data.description;}
 const body={embeds:payload.embeds.map(e=>e.toJSON()),components:payload.components.map(c=>c.toJSON()),
   allowed_mentions:{parse:[]},attachments:payload.files.map((f,index)=>({id:String(index),filename:f.name}))};
 const files=payload.files.map(f=>({data:fs.readFileSync(f.attachment),name:f.name}));
 const rest=new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
 const message=old?await rest.patch(Routes.channelMessage(old.channel_id,old.message_id),{body,files}):
   await rest.post(Routes.channelMessages(cfg.channels[kind]),{body,files});
 if(!old)db.run('INSERT INTO panels(kind,channel_id,message_id,spec) VALUES(?,?,?,?)',kind,cfg.channels[kind],message.id,JSON.stringify(spec));
 else db.run('UPDATE panels SET spec=? WHERE id=?',JSON.stringify(spec),old.id);
 const verified=await rest.get(Routes.channelMessage(cfg.channels[kind],message.id));
 console.log(JSON.stringify({tipo:kind,titulo:verified.embeds[0]?.title,botao:verified.components[0]?.components[0]?.label,
   miniatura:!!verified.embeds[0]?.thumbnail,link:`https://discord.com/channels/${cfg.guildId}/${cfg.channels[kind]}/${message.id}`}));
}finally{db.db.close();}
