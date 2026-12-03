// Node.js ES modules — offline diagnostic that never logs into Discord.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
process.chdir(root);
if(fs.existsSync('.env'))process.loadEnvFile('.env');
const problems=[];const warnings=[];
const id=value=>/^\d{17,20}$/.test(String(value??''));
const secret=value=>Boolean(String(value??'').trim());
let config;
try{config=JSON.parse(fs.readFileSync('config.json','utf8'));}catch(error){console.error('Falha ao ler config.json:',error.message);process.exit(2);}
if(!secret(process.env.DISCORD_TOKEN))problems.push('DISCORD_TOKEN ausente no ambiente.');
if(!id(process.env.GUILD_ID))problems.push('GUILD_ID ausente ou inválido no ambiente.');
if(!config?.roles||!config?.channels)problems.push('config.json precisa conter roles e channels.');
const checkObject=(label,object)=>{for(const [key,value] of Object.entries(object??{})){if(['ticketCategories','staff'].includes(key))continue;if(value!==''&&!id(value))problems.push(`${label}.${key} tem ID inválido: ${String(value)}`);}};
checkObject('roles',config.roles);checkObject('channels',config.channels);
for(const [key,value] of Object.entries(config.channels?.ticketCategories??{}))if(value!==''&&!id(value))problems.push(`channels.ticketCategories.${key} tem ID inválido.`);
if(!fs.existsSync('.env.example'))problems.push('.env.example ausente.');
const pidFile=path.join('data','bot.pid');
if(fs.existsSync(pidFile)){
  const pid=Number(fs.readFileSync(pidFile,'utf8').trim());
  if(Number.isInteger(pid)&&pid>0){try{process.kill(pid,0);warnings.push(`Instância de produção detectada (PID ${pid}); nenhuma conexão foi aberta.`);}catch{warnings.push('bot.pid existe, mas o processo não está ativo; pode ser um arquivo stale.');}}
}
const source=fs.readFileSync(path.join('src','commands.mjs'),'utf8');
const names=[...source.matchAll(/command\('([^']+)'/g)].map(m=>m[1]);
console.log(`Avenida Brasil — diagnóstico offline`);
console.log(`Comandos registrados no código: ${names.length}`);
console.log(`Token configurado: ${secret(process.env.DISCORD_TOKEN)?'sim':'não'} | Guild válida: ${id(process.env.GUILD_ID)?'sim':'não'}`);
for(const warning of warnings)console.log(`⚠️ ${warning}`);
if(problems.length){for(const problem of problems)console.log(`❌ ${problem}`);process.exitCode=1;}else console.log('✅ Configuração estrutural válida. O diagnóstico não iniciou uma segunda instância.');
