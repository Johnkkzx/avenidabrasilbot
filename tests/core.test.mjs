import test from 'node:test';
import assert from 'node:assert/strict';
import {KeyLock,WorkQueue,mayClose,mayReview,reviewWindow,memberRoleIds,memberHasAnyRole,canManageByRoles,isDelegatedCustomId,isSendableTextChannel} from '../src/core.mjs';

test('KeyLock serializa tarefas com a mesma chave', async()=>{
  const lock=new KeyLock();
  const order=[];
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const first=lock.run('user-1',async()=>{order.push('first-start');await gate;order.push('first-end');});
  const second=lock.run('user-1',async()=>{order.push('second');});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(order,['first-start']);
  release();
  await Promise.all([first,second]);
  assert.deepEqual(order,['first-start','first-end','second']);
});

test('KeyLock permite tarefas de chaves diferentes em paralelo', async()=>{
  const lock=new KeyLock();
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const first=lock.run('a',()=>gate);
  let ran=false;
  await lock.run('b',()=>{ran=true;});
  assert.equal(ran,true);
  release();
  await first;
});

test('WorkQueue respeita concorrência e executa fila', async()=>{
  const queue=new WorkQueue(1,5);
  const sequence=[];
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const first=queue.run(async()=>{sequence.push('start');await gate;sequence.push('end');});
  const second=queue.run(async()=>sequence.push('next'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sequence,['start']);
  release();
  await Promise.all([first,second]);
  assert.deepEqual(sequence,['start','end','next']);
});

test('permissões de tickets respeitam o Financeiro',()=>{
  const roles={director:'d',admin:'a',support:'s'};
  assert.equal(mayClose(['s'],roles,'suporte'),true);
  assert.equal(mayClose(['s'],roles,'financeiro'),false);
  assert.equal(mayClose(['a'],roles,'financeiro'),false);
  assert.equal(mayClose(['d'],roles,'financeiro'),true);
  assert.equal(mayReview(['s'],roles),false);
  assert.equal(mayReview(['d'],roles),true);
});

test('reviewWindow mostra somente cinco candidaturas ativas em ordem',()=>{
  const rows=Array.from({length:8},(_,i)=>({id:8-i,status:i===1?'rejected':'pending'}));
  assert.deepEqual(reviewWindow(rows).map(r=>r.id),[1,2,3,4,5]);
});


test('memberRoleIds aceita payload bruto e GuildMember cache',()=>{
  assert.deepEqual(memberRoleIds({roles:['111','222']}),['111','222']);
  assert.deepEqual(memberRoleIds({roles:{cache:new Map([['333',{}],['444',{}]])}}),['333','444']);
});

test('permissão de painel funciona sem REST extra e respeita owner/cargo',()=>{
  const roles={director:'111',admin:'222'};
  assert.equal(memberHasAnyRole({roles:['222']},[roles.director,roles.admin]),true);
  assert.equal(memberHasAnyRole({roles:['333']},[roles.director,roles.admin]),false);
  assert.equal(canManageByRoles({user:{id:'owner'},roles:[]},'owner','owner',[]),true);
});


test('roteador principal não disputa interações com módulos auxiliares',()=>{
  for(const id of ['community:apply','organization:apply','business:edit','staffponto:start','jobs:edit','citylog:open']) {
    assert.equal(isDelegatedCustomId(id),true,id);
  }
  assert.equal(isDelegatedCustomId('ticket:close:5'),false);
  assert.equal(isDelegatedCustomId(undefined),false);
});

test('validação de canal não chama isTextBased quando o valor não é um canal',()=>{
  assert.equal(isSendableTextChannel(undefined),false);
  assert.equal(isSendableTextChannel(new Map()),false);
  assert.equal(isSendableTextChannel({isTextBased:true,send(){}}),false);
  assert.equal(isSendableTextChannel({isTextBased(){return false},send(){}}),false);
  assert.equal(isSendableTextChannel({isTextBased(){return true},send(){}}),true);
});
