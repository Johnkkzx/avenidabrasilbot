import {cityLogs} from './city-log-store.mjs';
import http from 'node:http';
import fs from 'node:fs';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {Store} from './store.mjs';
let db,started=false;
export function startGameBridge(){
 if(started)return;
 const config=JSON.parse(fs.readFileSync('game-bridge.json','utf8'));
 const configuredKey=process.env.GAME_BRIDGE_KEY;
 if(!/^[a-f0-9]{64}$/i.test(configuredKey??''))throw Error('Chave da integração ausente ou inválida. Configure GAME_BRIDGE_KEY no .env e use a mesma chave no resource FiveM.');
 const key=Buffer.from(configuredKey,'hex');db=new Store('data/avenida.sqlite');
 db.db.exec(`CREATE TABLE IF NOT EXISTS game_tokens(token TEXT PRIMARY KEY,identity TEXT NOT NULL UNIQUE,discord TEXT NOT NULL,name TEXT);CREATE TABLE IF NOT EXISTS game_decisions(id INTEGER PRIMARY KEY,token TEXT NOT NULL,discord TEXT NOT NULL,reviewer TEXT NOT NULL,acked INTEGER NOT NULL DEFAULT 0);CREATE TABLE IF NOT EXISTS game_nonces(id TEXT PRIMARY KEY,at INTEGER NOT NULL);`);
 started=true;
 function seal(value){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);const data=Buffer.concat([c.update(JSON.stringify(value)),c.final()]);return JSON.stringify({iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),data:data.toString('base64')});}
 function open(raw){const e=JSON.parse(raw),d=createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'base64'));d.setAuthTag(Buffer.from(e.tag,'base64'));return JSON.parse(Buffer.concat([d.update(Buffer.from(e.data,'base64')),d.final()]).toString());}
 let count=0;const limiter=setInterval(()=>{count=0;},1000);limiter.unref();
 const server=http.createServer(async(req,res)=>{
  if(++count>100){res.writeHead(429).end();return;}
  if(req.method!=='POST'||req.url!=='/avenida-bridge'){res.writeHead(404).end();return;}
  let raw='';try{
   for await(const chunk of req){raw+=chunk;if(raw.length>524288)throw Error('Limite');}
   const value=open(raw);
   if(!/^[a-f0-9]{32}$/.test(value.id)||Math.abs(Date.now()-value.at)>120000)throw Error('Validade');
   db.run('DELETE FROM game_nonces WHERE at<?',Date.now()-240000);
   db.run('INSERT INTO game_nonces VALUES(?,?)',value.id,Date.now());
   let result={};
   if(typeof value.action==='string'&&value.action.startsWith('logs:')){result=cityLogs().handle(value);}
   else if(value.action==='register'){
    if(!/^AB-[A-F0-9]{16}$/.test(value.token)||!/^\d{17,20}$/.test(value.discord)||!/^[a-f0-9]{64}$/.test(value.identity))throw Error('Registro');
    const existing=db.get('SELECT * FROM game_tokens WHERE token=? OR identity=?',value.token,value.identity);
    if(existing&&(existing.identity!==value.identity||existing.token!==value.token||existing.discord!==value.discord))throw Error('Vínculo');
    if(!existing)db.run('INSERT INTO game_tokens VALUES(?,?,?,?)',value.token,value.identity,value.discord,String(value.name??'').slice(0,100));
   }else if(value.action==='decisions'){
    result.decisions=db.all('SELECT * FROM game_decisions WHERE acked=0 ORDER BY id LIMIT 50');
   }else if(value.action==='ack'){
    if(!Array.isArray(value.ids)||value.ids.length>50||value.ids.some(id=>!Number.isSafeInteger(id)))throw Error('Confirmação');
    for(const id of value.ids)db.run('UPDATE game_decisions SET acked=1 WHERE id=?',id);
   }else throw Error('Ação');
   res.writeHead(200,{'content-type':'application/json'}).end(seal({ok:true,id:value.id,at:Date.now(),...result}));
  }catch{res.writeHead(400).end();}
 });
 server.requestTimeout=15000;server.headersTimeout=10000;
 server.on('error',e=>{console.error('[Ponte FiveM] '+e.code);fs.writeFileSync('data/game-bridge-status.json',JSON.stringify({online:false,error:e.code,at:new Date().toISOString()}));});
 server.listen(config.port,config.host??'127.0.0.1',()=>{console.log('[Ponte FiveM] Aguardando sincronização da cidade.');fs.writeFileSync('data/game-bridge-status.json',JSON.stringify({online:true,port:config.port,at:new Date().toISOString()}));});
 server.unref();
}
export async function releaseGameToken({id,token,discord,reviewer}){
 if(!db)throw Error('Ponte FiveM não configurada.');
 token=token.trim().toUpperCase();
 const record=db.get('SELECT * FROM game_tokens WHERE token=?',token);
 if(!record)throw Error('Token não sincronizado. O jogador deve tentar conectar no FiveM e conferir o token.');
 if(record.discord!==discord)throw Error('Este token pertence a outra conta Discord.');
 const previous=db.get('SELECT * FROM game_decisions WHERE id=?',id);
 if(previous&&(previous.token!==token||previous.discord!==discord))throw Error('Solicitação divergente.');
 if(!previous)db.run('INSERT INTO game_decisions(id,token,discord,reviewer) VALUES(?,?,?,?)',id,token,discord,reviewer);
 for(let attempt=0;attempt<15;attempt++){
  if(db.get('SELECT acked FROM game_decisions WHERE id=?',id)?.acked)return;
  await new Promise(resolve=>setTimeout(resolve,2000));
 }
 throw Error('Liberação enviada, mas a cidade ainda não confirmou. A solicitação continua pendente. Tente confirmar novamente em instantes.');
}
