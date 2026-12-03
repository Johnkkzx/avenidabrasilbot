import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const roots=['index.js','src','tools','tests'];
const files=[];
function visit(target){
  const stat=fs.statSync(target);
  if(stat.isFile()){
    if(/\.(?:mjs|js)$/.test(target))files.push(target);
    return;
  }
  for(const entry of fs.readdirSync(target,{withFileTypes:true})){
    if(entry.name==='node_modules'||entry.name==='data'||entry.name==='.git')continue;
    const child=path.join(target,entry.name);
    if(entry.isDirectory())visit(child);
    else if(/\.(?:mjs|js)$/.test(entry.name))files.push(child);
  }
}
for(const root of roots)if(fs.existsSync(root))visit(root);
let failed=0;
for(const file of files){
  const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
  if(result.status!==0){failed++;process.stderr.write(`\n[ERRO] ${file}\n${result.stderr||result.stdout}`);}
}
if(failed){console.error(`\n${failed} arquivo(s) com erro de sintaxe.`);process.exitCode=1;}
else console.log(`Sintaxe validada: ${files.length} arquivo(s) JavaScript/ESM.`);
