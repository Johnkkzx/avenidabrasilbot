import fs from 'node:fs';
import {REST,Routes} from 'discord.js';
import {Store} from '../src/store.mjs';
import {panelPayload} from '../src/ui.mjs';

const statusFile='data/proposal-panel-status.json';
const previous=fs.existsSync(statusFile)?JSON.parse(fs.readFileSync(statusFile,'utf8')):null;
if(!previous?.success || previous?.version!==3) {
 const db=new Store('data/avenida.sqlite');
 const defaults=JSON.parse(fs.readFileSync('config.json','utf8'));
 const saved=db.setting('config',{});
 const cfg={...defaults,...saved,channels:{...defaults.channels,...saved.channels},guildId:process.env.GUILD_ID};
 const channelId=cfg.channels?.proposal;
 const status={success:false,channelId,version:3};
 try {
  if(!/^[0-9]{17,20}$/.test(channelId??''))throw Error('Configure channels.proposal no config.json.');
  const old=db.get('SELECT * FROM panels WHERE kind=? AND channel_id=?','proposal',channelId);
  const spec={
   title:'PROPOSTA DO SERVIDOR | AVENIDA BRASIL',
   text:'🌆 **Viva o Rio. Construa sua história.**\n\n'+
    'O Avenida Brasil oferece um **RP sério, imersivo e com identidade carioca**, onde suas escolhas têm consequências e cada personagem tem espaço para desenvolver sua trajetória.\n\n'+
    '🎭 **Interpretação em primeiro lugar:** os sistemas apoiam a história; não substituem o RP.\n\n'+
    '🚔 **Crime vai além do confronto:** comunidades terão vida, com entrada e convivência de moradores, comércio e histórias do dia a dia. Relações, negociações, investigações e conflitos devem gerar RP para todos — não apenas troca de tiros.\n\n'+
    '📖 **Histórias com continuidade:** valorize a vida, respeite o contexto e dê sentido às atitudes do seu personagem.\n\n'+
    '🤝 **Novatos são bem-vindos:** disposição para aprender e compromisso com as regras fazem a diferença.\n\n'+
    '**Sua história começa aqui. Faça cada escolha valer a pena.**',
   color:'#e31b23',footer:'Avenida Brasil • Roleplay',thumbPath:'assets/load.gif'
  };
  const p=panelPayload('personalizado',cfg,spec);
  const body={embeds:p.embeds.map(e=>e.toJSON()),components:[],allowed_mentions:{parse:[]},
    attachments:p.files.map((f,index)=>({id:String(index),filename:f.name}))};
  const files=p.files.map(f=>({data:fs.readFileSync(f.attachment),name:f.name}));
  const rest=new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
  const message=old?await rest.patch(Routes.channelMessage(channelId,old.message_id),{body,files}):
    await rest.post(Routes.channelMessages(channelId),{body,files});
  if(old)db.run('UPDATE panels SET spec=?,message_id=? WHERE id=?',JSON.stringify(spec),message.id,old.id);
  else db.run('INSERT INTO panels(kind,channel_id,message_id,spec) VALUES(?,?,?,?)','proposal',channelId,message.id,JSON.stringify(spec));
  const verified=await rest.get(Routes.channelMessage(channelId,message.id));
  status.success=verified.embeds?.[0]?.title===spec.title&&!!verified.embeds[0].thumbnail;
  status.messageId=message.id;
  status.logo=!!verified.embeds?.[0]?.thumbnail;
  status.link=`https://discord.com/channels/${process.env.GUILD_ID}/${channelId}/${message.id}`;
  console.log('[Proposta] Painel publicado e conferido.');
 }catch(error){status.error=String(error.code??error.name);console.error('[Proposta] Falha: '+status.error);}
 finally{db.db.close();status.updatedAt=new Date().toISOString();fs.writeFileSync(statusFile,JSON.stringify(status,null,2));}
}
