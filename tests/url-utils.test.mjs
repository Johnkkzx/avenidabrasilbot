import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHttpUrl, safeHttpUrl } from '../src/url-utils.mjs';

test('URLs opcionais vazias não geram Invalid URL', () => {
  assert.equal(parseHttpUrl(''), null);
  assert.equal(parseHttpUrl('   '), null);
  assert.equal(safeHttpUrl(''), null);
  assert.equal(safeHttpUrl('https://'), null);
});

test('aceita URLs HTTPS válidas e normaliza espaços externos', () => {
  assert.equal(parseHttpUrl('  https://example.com/regras  '), 'https://example.com/regras');
});

test('rejeita URLs incompletas com mensagem amigável', () => {
  assert.throws(() => parseHttpUrl('https://', { label: 'Link das regras' }), /Link das regras inválida/);
  assert.throws(() => parseHttpUrl('http://example.com'), /HTTPS válido/);
});

test('aceita HTTP ou HTTPS quando o endpoint permite ambos', () => {
  assert.equal(parseHttpUrl('http://localhost:30120/status', { httpsOnly: false }), 'http://localhost:30120/status');
  assert.throws(() => parseHttpUrl('ftp://example.com', { httpsOnly: false }), /HTTP ou HTTPS válido/);
});
