import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.mjs';

test('Store persiste configurações e auditoria e gera backup', async(t)=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'avenida-bot-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const store=new Store(path.join(dir,'bot.sqlite'));
  try{
    store.set('config',{cityName:'Avenida Brasil'});
    assert.deepEqual(store.setting('config',{}),{cityName:'Avenida Brasil'});
    store.audit('Teste',{user:'123'});
    assert.equal(store.get('SELECT event FROM audits ORDER BY id DESC LIMIT 1').event,'Teste');
    const backup=await store.backup(path.join(dir,'backups'));
    assert.equal(fs.existsSync(backup),true);
  }finally{store.db.close();}
});
