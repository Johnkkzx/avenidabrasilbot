import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const config=JSON.parse(fs.readFileSync(new URL('../config.json',import.meta.url),'utf8'));

test('somente os cargos iniciais confirmados ficam preenchidos no config',()=>{
  assert.equal(config.roles.citizen,'1577114145952895116');
  assert.equal(config.roles.visitor,'1577114149690015785');
  assert.equal(config.roles.staffPoint,'1577114113430126633');
  for (const key of ['director','coordinator','supervisor','admin','moderator','support','apprentice','finance','waitingInterview']) {
    assert.equal(config.roles[key] ?? '', '', `O cargo ${key} deve ser configurado pelo /menu`);
  }
});

test('somente os canais iniciais de punição ficam preenchidos',()=>{
  assert.equal(config.channels.warnings,'1577114626800222309');
  assert.equal(config.channels.bans,'1577114629312880761');
  assert.equal(config.channels.punishmentResults,'1577114632735424625');
  for (const key of ['tickets','ticketPanel','openTicket','ticketHistory','logs','moderationLogs','allowlist','review','allowlistLogs','manualApproval','hierarchy','staffPay','suggestions','welcome']) {
    assert.equal(config.channels[key] ?? '', '', `O canal ${key} deve ser configurado pelo /menu`);
  }
  for (const [key,id] of Object.entries(config.channels.ticketCategories ?? {})) assert.equal(id,'',`A categoria ${key} deve ser configurada pelo /menu`);
});

test('o .env.example contém todas as variáveis ainda lidas pelo código',()=>{
  const envExample=fs.readFileSync(new URL('../.env.example',import.meta.url),'utf8');
  // qbox-bridge.mjs is legacy and has no active caller in the current bot flow.
  const files=['../index.js','../src/bot.mjs','../src/rename-webhook.mjs','../src/game-bridge.mjs'];
  const source=files.map(file=>fs.readFileSync(new URL(file,import.meta.url),'utf8')).join('\n');
  const referenced=[...new Set(source.match(/process\.env\.([A-Z0-9_]+)/g)?.map(v=>v.split('.').at(-1)) ?? [])];
  for (const name of referenced) assert.match(envExample,new RegExp('^'+name+'=', 'm'),`Falta ${name} no .env.example`);
});
