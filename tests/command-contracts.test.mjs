import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {commands} from '../src/commands.mjs';

const registered=new Set(commands.map(command=>command.name));
const core=new Set(['painel','menu','configurar','diagnostico','backup','aguardar-avaliacao','aprovar','reprovar','alinhamento','retiraralinhamento']);
const extended=new Set(['embed','adv','ban','resultss','feedback','ver-feedback','dm','say','lembrete','lembretes','cancelar-lembrete','sugestao','relatorio-ponto','relatorio-tickets']);

test('todo comando registrado possui um handler declarado',()=>{
  for(const name of registered)assert.ok(core.has(name)||extended.has(name),`Comando sem handler conhecido: ${name}`);
});

test('todos os handlers de comandos estão registrados',()=>{
  for(const name of [...core,...extended])assert.ok(registered.has(name),`Handler sem comando registrado: ${name}`);
});

test('comandos obrigatórios aparecem antes das opções opcionais',()=>{
  for(const command of commands){
    let optional=false;
    for(const option of command.options??[]){
      if(!option.required)optional=true;
      if(optional&&option.required)assert.fail(`${command.name}: opção obrigatória depois de opcional (${option.name})`);
    }
  }
});

test('o handler estendido reconhece exatamente os comandos administrativos',()=>{
  const source=fs.readFileSync(new URL('../src/extended.mjs',import.meta.url),'utf8');
  for(const name of extended)assert.match(source,new RegExp(`['"]${name}['"]`),`Handler estendido ausente: ${name}`);
});
