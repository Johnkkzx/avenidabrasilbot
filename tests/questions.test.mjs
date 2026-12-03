import test from 'node:test';
import assert from 'node:assert/strict';
import {questions,normalizeAnswer,validateAnswer} from '../src/questions.mjs';

test('quantidade de perguntas corresponde ao painel',()=>{
  assert.equal(questions.length,38);
});

test('normaliza quebras de linha e remove espaços externos',()=>{
  assert.equal(normalizeAnswer('  João\r\nSilva\u200b  '),'João\nSilva');
});

test('valida nome e sobrenome',()=>{
  assert.match(validateAnswer(0,'João'),/nome e sobrenome/i);
  assert.equal(validateAnswer(0,'João Silva'),null);
});

test('valida idade numérica',()=>{
  assert.match(validateAnswer(1,'dezoito'),/idade/i);
  assert.equal(validateAnswer(1,'18 anos'),null);
});

test('aceita história com cinco linhas ou 350 caracteres',()=>{
  assert.match(validateAnswer(2,'linha um'),/história precisa/i);
  assert.equal(validateAnswer(2,'um\ndois\ntres\nquatro\ncinco'),null);
  assert.equal(validateAnswer(2,'x'.repeat(350)),null);
});
