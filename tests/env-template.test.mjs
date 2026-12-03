import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const sample = fs.readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
const variables = new Map(sample.split(/\r?\n/).filter(line => /^[A-Z0-9_]+=/.test(line)).map(line => {
  const index = line.indexOf('=');
  return [line.slice(0, index), line.slice(index + 1)];
}));

test('modelo de ambiente contém apenas variáveis operacionais usadas pelo bot', () => {
  for (const key of ['DISCORD_TOKEN', 'GUILD_ID', 'ENABLE_PRESENCE_INTENT', 'GAME_BRIDGE_KEY', 'RENAME_WEBHOOK_HOST', 'RENAME_WEBHOOK_PORT', 'RENAME_WEBHOOK_TOKEN']) {
    assert.ok(variables.has(key), `Variável ausente: ${key}`);
  }
});

test('modelo preenche o servidor e mantém segredos vazios', () => {
  assert.equal(variables.get('GUILD_ID'), '1567715476761481236');
  assert.equal(variables.get('DISCORD_TOKEN'), '');
  assert.equal(variables.get('GAME_BRIDGE_KEY'), '');
  assert.equal(variables.get('RENAME_WEBHOOK_TOKEN'), '');
});

test('modelo não duplica IDs de cargos, canais ou categorias', () => {
  for (const key of variables.keys()) {
    assert.doesNotMatch(key, /ROLE|CHANNEL|CATEGORY|STAFF_ROLE|TICKET_PANEL|LOG_CHANNEL/);
  }
});

