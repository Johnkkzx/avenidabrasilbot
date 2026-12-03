import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { startRenameWebhook } from '../src/rename-webhook.mjs';

test('rename webhook exige bearer válido e valida o payload antes de chamar Discord', async () => {
  const calls = [];
  const server = startRenameWebhook({
    token: 'x'.repeat(40), host: '127.0.0.1', port: 0,
    onRename: async data => { calls.push(data); return { changed: true }; }
  });
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/rename`;
  try {
    const unauthorized = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ discordId: '12345678901234567', nickname: 'Teste' }) });
    assert.equal(unauthorized.status, 401);
    const invalid = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${'x'.repeat(40)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ discordId: 'abc', nickname: 'Teste' }) });
    assert.equal(invalid.status, 400);
    assert.equal(calls.length, 0);
    const valid = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${'x'.repeat(40)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ discordId: '12345678901234567', nickname: 'Nome Teste' }) });
    assert.equal(valid.status, 200);
    assert.deepEqual(calls, [{ discordId: '12345678901234567', nickname: 'Nome Teste' }]);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('rename webhook não inicia com segredo fraco', () => {
  assert.throws(() => startRenameWebhook({ token: 'curto', onRename: async () => ({}) }), /32 caracteres/);
});
