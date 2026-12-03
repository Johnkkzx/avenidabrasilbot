import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRuntimeConfig } from '../src/configuration.mjs';

test('configurações persistidas substituem defaults em propriedades aninhadas', () => {
  const defaults = { roles: { director: '11111111111111111', support: '22222222222222222' }, channels: { logs: '33333333333333333', ticketCategories: { suporte: '44444444444444444', financeiro: '55555555555555555' } } };
  const saved = { roles: { director: '66666666666666666' }, channels: { ticketCategories: { financeiro: '77777777777777777' } } };
  const result = buildRuntimeConfig(defaults, saved);
  assert.equal(result.roles.director, saved.roles.director);
  assert.equal(result.roles.support, defaults.roles.support);
  assert.equal(result.channels.logs, defaults.channels.logs);
  assert.equal(result.channels.ticketCategories.suporte, defaults.channels.ticketCategories.suporte);
  assert.equal(result.channels.ticketCategories.financeiro, saved.channels.ticketCategories.financeiro);
});

test('variáveis de ambiente têm precedência e cargos adicionais são preservados', () => {
  const defaults = { roles: { director: '11111111111111111' }, channels: { logs: '22222222222222222' } };
  const saved = { roles: { director: '33333333333333333', staff: ['44444444444444444'] } };
  const result = buildRuntimeConfig(defaults, saved, { director: '55555555555555555' }, { logs: '66666666666666666' }, ['77777777777777777']);
  assert.equal(result.roles.director, '55555555555555555');
  assert.equal(result.channels.logs, '66666666666666666');
  assert.deepEqual(result.roles.staff.sort(), ['44444444444444444', '77777777777777777'].sort());
});
