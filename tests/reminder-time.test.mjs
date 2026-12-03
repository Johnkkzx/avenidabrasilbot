import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReminderDate } from '../src/reminder-time.mjs';

test('data e hora sem fuso usam o horário de Brasília', () => {
  assert.equal(parseReminderDate('2026-12-01 20:30'), Date.parse('2026-12-01T20:30:00-03:00'));
  assert.equal(parseReminderDate('2026-12-01T20:30'), Date.parse('2026-12-01T20:30:00-03:00'));
});

test('rejeita datas locais impossíveis', () => {
  assert.ok(Number.isNaN(parseReminderDate('2026-02-30 20:30')));
  assert.ok(Number.isNaN(parseReminderDate('2026-12-01 25:00')));
});

test('preserva o fuso explícito do formato ISO', () => {
  assert.equal(parseReminderDate('2026-12-01T20:30:00-03:00'), Date.parse('2026-12-01T20:30:00-03:00'));
});
