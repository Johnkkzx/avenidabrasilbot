import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
export const kinds={death:'💀 Mortes e quedas',inventory:'📦 Movimentações de itens',money:'💰 Financeiro',connection:'🚪 Conexões e personagens'};
const short=(v,n=100)=>String(v??'').slice(0,n);
export class CityLogStore{
 constructor(filename='data/city-logs.sqlite'){
  fs.mkdirSync('data',{recursive:true});this.db=new DatabaseSync(filename);
  this.db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;
   CREATE TABLE IF NOT EXISTS players(key TEXT PRIMARY KEY,name TEXT NOT NULL,cpf TEXT,cid TEXT,source INTEGER,seen_at INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,event_id TEXT NOT NULL UNIQUE,kind TEXT NOT NULL,at INTEGER NOT NULL,summary TEXT NOT NULL,data TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS subjects(seq INTEGER NOT NULL REFERENCES events(seq) ON DELETE CASCADE,player_key TEXT NOT NULL,PRIMARY KEY(seq,player_key));
   CREATE INDEX IF NOT EXISTS subjects_player ON subjects(player_key,seq DESC);
   CREATE INDEX IF NOT EXISTS events_kind_at ON events(kind,at DESC);
   CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,player_key TEXT NOT NULL,source INTEGER NOT NULL,created_at INTEGER NOT NULL,status TEXT NOT NULL,result TEXT);
   CREATE TABLE IF NOT EXISTS consultations(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,staff TEXT NOT NULL,player_key TEXT NOT NULL,kind TEXT NOT NULL,action TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
 }
 get(sql,...p){return this.db.prepare(sql).get(...p);}
 all(sql,...p){return this.db.prepare(sql).all(...p);}
 run(sql,...p){return this.db.prepare(sql).run(...p);}
 validatePlayer(p){
  if(!p||typeof p!=='object'||!/^(cpf|cid):[A-Za-z0-9_-]{1,50}$/.test(p.key))throw Error('Identificador inválido');
  return {key:p.key,name:short(p.name,100)||'Personagem',cpf:short(p.cpf,40),cid:short(p.cid,50)};
 }
 player(p,presence=false){
  const v=this.validatePlayer(p);
  this.run('INSERT INTO players(key,name,cpf,cid) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET name=excluded.name,cpf=excluded.cpf,cid=excluded.cid',v.key,v.name,v.cpf,v.cid);
  if(presence){
   if(p.online&&Number.isSafeInteger(p.source)&&p.source>0){
    this.run('UPDATE players SET source=NULL WHERE source=? AND key<>?',p.source,v.key);
    this.run('UPDATE players SET source=?,seen_at=? WHERE key=?',p.source,Date.now(),v.key);
   }else this.run('UPDATE players SET source=NULL,seen_at=? WHERE key=?',Date.now(),v.key);
  }
  return v;
 }
 ingest(value){
  for(const key of ['players','events'])if(value[key]&&typeof value[key]==='object'&&!Array.isArray(value[key])&&Object.keys(value[key]).length===0)value[key]=[];
  if(!Array.isArray(value.players)||value.players.length>30||!Array.isArray(value.events)||value.events.length>30)throw Error('Lote inválido');
  const ack=[],rejected=[];
  this.db.exec('BEGIN IMMEDIATE');
  try{
   for(const p of value.players)this.player(p,true);
   for(const event of value.events){
    let subjects,data;
    try{
     if(!event||!/^[a-f0-9-]{36}$/i.test(event.event_id)||!kinds[event.kind]||!Number.isSafeInteger(event.at)||event.at<0||event.at>Date.now()+300000)throw Error('Evento inválido');
     if(!Array.isArray(event.subjects)||!event.subjects.length||event.subjects.length>4)throw Error('Participantes inválidos');
     subjects=event.subjects.map(p=>this.validatePlayer(p));
     data=JSON.stringify(event.data??{});if(data.length>16000)throw Error('Evento grande');
    }catch{if(typeof event?.event_id==='string')rejected.push(short(event.event_id,36));continue;}
    for(const p of subjects)this.player(p);
    const insert=this.run('INSERT OR IGNORE INTO events(event_id,kind,at,summary,data) VALUES(?,?,?,?,?)',event.event_id,event.kind,event.at,short(event.summary,500),data);
    if(insert.changes)for(const p of subjects)this.run('INSERT OR IGNORE INTO subjects VALUES(?,?)',Number(insert.lastInsertRowid),p.key);
    ack.push(event.event_id);
   }
   this.db.exec('COMMIT');return {ack,rejected};
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 resolve(input){
  const query=input.trim();
  if(/^(?:id:)?\d{1,6}$/i.test(query)){
   const source=Number(query.replace(/^id:/i,''));
   const p=this.get('SELECT * FROM players WHERE source=? AND seen_at>?',source,Date.now()-90000);
   if(!p)throw Error('ID não está online ou ainda não foi sincronizado. Para um personagem offline, informe cpf:NUMERO ou cid:IDENTIFICADOR.');return p;
  }
  let key=query.toLowerCase().startsWith('cpf:')?'cpf:'+query.slice(4).replace(/\D/g,''):query.startsWith('cid:')?query:null;
  if(!key)throw Error('Use o ID online, como 3, ou um identificador permanente, como cpf:12345678901.');
  const p=this.get('SELECT * FROM players WHERE key=?',key);if(!p)throw Error('Personagem não encontrado nos registros capturados.');return p;
 }
 search(key,kind,hours,cutoff=null,page=0){
  const max=cutoff??this.get('SELECT COALESCE(MAX(seq),0) n FROM events').n;
  const where=`s.player_key=? AND e.seq<=? AND e.at>=?${kind==='all'?'':' AND e.kind=?'}`;
  const args=[key,max,Date.now()-hours*3600000,...(kind==='all'?[]:[kind])];
  const total=this.get(`SELECT COUNT(*) n FROM events e JOIN subjects s ON s.seq=e.seq WHERE ${where}`,...args).n;
  const rows=this.all(`SELECT e.* FROM events e JOIN subjects s ON s.seq=e.seq WHERE ${where} ORDER BY e.seq DESC LIMIT 6 OFFSET ?`,...args,page*6);
  return {rows,total,cutoff:max};
 }
 export(key,kind,hours,cutoff){
  return this.all(`SELECT e.* FROM events e JOIN subjects s ON s.seq=e.seq WHERE s.player_key=? AND e.seq<=? AND e.at>=? ${kind==='all'?'':'AND e.kind=?'} ORDER BY e.seq DESC LIMIT 5000`,key,cutoff,Date.now()-hours*3600000,...(kind==='all'?[]:[kind]));
 }
 audit(staff,key,kind,action){this.run('INSERT INTO consultations(at,staff,player_key,kind,action) VALUES(?,?,?,?,?)',Date.now(),staff,key,kind,action);}
 async inventory(player){
  if(this.get("SELECT COUNT(*) n FROM requests WHERE status='pending' AND created_at>?",Date.now()-20000).n>=30)throw Error('Há muitas consultas de inventário aguardando. Tente em instantes.');
  if(!player.source||player.seen_at<Date.now()-90000)throw Error('O personagem precisa estar online para consultar o inventário atual.');
  const id=randomUUID();this.run("INSERT INTO requests VALUES(?,?,?,?,'pending',NULL)",id,player.key,player.source,Date.now());
  for(let i=0;i<40;i++){
   const r=this.get('SELECT * FROM requests WHERE id=?',id);
   if(r.status==='done'){
    const result=JSON.parse(r.result);if(!result.ok)throw Error(short(result.error,250)||'Inventário indisponível.');return result;
   }
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  this.run("UPDATE requests SET status='expired' WHERE id=? AND status='pending'",id);throw Error('A cidade não respondeu em 20 segundos. Confira avenida_logs_diag no txAdmin.');
 }
 handle(value){
  if(value.action==='logs:push')return this.ingest(value);
  if(value.action==='logs:requests')return {requests:this.all("SELECT id,player_key,source FROM requests WHERE status='pending' AND created_at>? ORDER BY created_at LIMIT 5",Date.now()-20000)};
  if(value.action==='logs:result'){
   if(typeof value.requestId!=='string'||typeof value.result!=='object')throw Error('Resposta inválida');
   const result=JSON.stringify(value.result);if(result.length>250000)throw Error('Inventário grande demais');
   this.run("UPDATE requests SET status='done',result=? WHERE id=? AND status='pending' AND created_at>?",result,value.requestId,Date.now()-20000);return {};
  }
  throw Error('Ação de logs inválida');
 }
 cleanup(){
  this.run('DELETE FROM events WHERE at<?',Date.now()-30*86400000);
  this.run('DELETE FROM requests WHERE created_at<?',Date.now()-3600000);
 }
}
let shared;
export function cityLogs(){return shared??=new CityLogStore();}
