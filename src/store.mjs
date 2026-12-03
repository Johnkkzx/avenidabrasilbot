import { DatabaseSync, backup } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

function addColumn(db, table, name, definition) {
  const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
  if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
}

export class Store {
  constructor(filename) {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    this.filename = filename;
    this.db = new DatabaseSync(filename);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(user_id TEXT PRIMARY KEY,channel_id TEXT,created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS applications(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,
        answers TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',claimed_by TEXT,created_at INTEGER NOT NULL,
        reviewer TEXT,reason TEXT,decided_at INTEGER,notified INTEGER NOT NULL DEFAULT 0,logged INTEGER NOT NULL DEFAULT 0);
      DROP INDEX IF EXISTS one_application;
      CREATE UNIQUE INDEX IF NOT EXISTS one_application ON applications(user_id) WHERE status IN ('pending','reviewing','processing','awaiting_interview');
      CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,kind TEXT NOT NULL,
        channel_id TEXT,form TEXT NOT NULL,status TEXT NOT NULL,claimed_by TEXT,created_at INTEGER NOT NULL,
        last_at INTEGER NOT NULL,reminded_at INTEGER,closed_by TEXT,closed_at INTEGER,reason TEXT,
        transcript TEXT,rating INTEGER,header_id TEXT,log_id TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS one_ticket ON tickets(user_id) WHERE status IN ('creating','open','closing');
      CREATE TABLE IF NOT EXISTS panels(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL,spec TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audits(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at INTEGER NOT NULL,event TEXT NOT NULL,details TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS releases(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,
        character_name TEXT NOT NULL,release_token TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,message_id TEXT,reviewer TEXT,reason TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS one_release ON releases(user_id) WHERE status='pending';
      CREATE TABLE IF NOT EXISTS allowlist_expirations(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,channel_id TEXT,expired_at INTEGER NOT NULL,step INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS pending_punishments(id INTEGER PRIMARY KEY AUTOINCREMENT,type TEXT NOT NULL,user_id TEXT NOT NULL,
        game_id TEXT NOT NULL,reason TEXT NOT NULL,duration TEXT,details TEXT,created_by TEXT NOT NULL,created_at INTEGER NOT NULL,channel_id TEXT NOT NULL);
    `);
    for (const [name, definition] of Object.entries({
      step: 'INTEGER NOT NULL DEFAULT 0', answers: "TEXT NOT NULL DEFAULT '[]'", deadline: 'INTEGER NOT NULL DEFAULT 0',
      character_name: "TEXT NOT NULL DEFAULT ''", message_id: "TEXT NOT NULL DEFAULT ''", identity_verified: 'INTEGER NOT NULL DEFAULT 0'
    })) addColumn(this.db, 'sessions', name, definition);
    for (const [name, definition] of Object.entries({
      character_name: "TEXT NOT NULL DEFAULT ''", identity_verified: 'INTEGER NOT NULL DEFAULT 0',
      final_approved_by: 'TEXT', final_approved_at: 'INTEGER', release_token_hash: 'TEXT',
      review_channel_id: "TEXT NOT NULL DEFAULT ''", review_message_id: "TEXT NOT NULL DEFAULT ''"
    })) addColumn(this.db, 'applications', name, definition);
    for (const [name, definition] of Object.entries({
      created_by: 'TEXT', created_at: 'INTEGER', status: "TEXT NOT NULL DEFAULT 'active'"
    })) addColumn(this.db, 'panels', name, definition);
    this.db.exec('CREATE INDEX IF NOT EXISTS sessions_deadline ON sessions(deadline);');
  }
  get(sql, ...params) { return this.db.prepare(sql).get(...params); }
  all(sql, ...params) { return this.db.prepare(sql).all(...params); }
  run(sql, ...params) { return this.db.prepare(sql).run(...params); }
  setting(key, fallback) { const r = this.get('SELECT value FROM settings WHERE key=?', key); return r ? JSON.parse(r.value) : fallback; }
  set(key, value) { this.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value)); }
  audit(event, details) { this.run('INSERT INTO audits(created_at,event,details) VALUES(?,?,?)', Date.now(), event, JSON.stringify(details)); }
  activeTicket(user) { return this.get("SELECT * FROM tickets WHERE user_id=? AND status IN ('creating','open','closing')", user); }
  activeApplication(user) { return this.get("SELECT * FROM applications WHERE user_id=? AND status IN ('pending','reviewing','processing','awaiting_interview')", user); }
  queue() { return this.all("SELECT * FROM applications WHERE status IN ('pending','reviewing','processing') ORDER BY id"); }
  async backup(directory) {
    fs.mkdirSync(directory, { recursive: true });
    const filename = path.join(directory, `backup-${Date.now()}.sqlite`);
    await backup(this.db, filename);
    const names = fs.readdirSync(directory).filter(n => /^backup-\d+\.sqlite$/.test(n)).sort().reverse();
    for (const name of names.slice(96)) fs.unlinkSync(path.join(directory, name));
    return filename;
  }
}

export class KeyLock {
  #tails = new Map();
  async run(key, fn) {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    let release;
    const current = new Promise(resolve => { release = resolve; });
    this.#tails.set(key, current);
    await previous;
    try { return await fn(); } finally { release(); if (this.#tails.get(key) === current) this.#tails.delete(key); }
  }
}

export class WorkQueue {
  constructor(concurrency = 2, maxPending = 500) { this.concurrency = concurrency; this.maxPending = maxPending; this.active = 0; this.pending = []; }
  run(fn) {
    if (this.pending.length >= this.maxPending) return Promise.reject(Error('Servidor ocupado. Tente novamente em alguns segundos.'));
    return new Promise((resolve, reject) => { this.pending.push({ fn, resolve, reject }); this.pump(); });
  }
  pump() {
    while (this.active < this.concurrency && this.pending.length) {
      const task = this.pending.shift(); this.active++;
      Promise.resolve().then(task.fn).then(task.resolve, task.reject).finally(() => { this.active--; this.pump(); });
    }
  }
}
export function mayClose(roleIds, roles, kind) {
  const management = ['denuncia_staff', 'parceria', 'financeiro'].includes(kind)
    ? [roles.director, roles.coordinator, roles.supervisor].filter(Boolean)
    : [roles.director, roles.coordinator, roles.supervisor, roles.admin].filter(Boolean);
  const category = kind === 'financeiro' ? [roles.finance] : ['denuncia_staff', 'parceria'].includes(kind) ? [] : [roles.staffPoint, roles.moderator, roles.support, roles.apprentice, ...(roles.staff ?? [])];
  return [...management, ...category].filter(Boolean).some(id => roleIds.includes(id));
}
export function mayReview(roleIds, roles) { return [roles.director, roles.coordinator, roles.supervisor, roles.admin].filter(Boolean).some(id => roleIds.includes(id)); }
export function reviewWindow(applications) { return applications.filter(a => ['pending', 'reviewing', 'processing'].includes(a.status)).sort((a, b) => a.id - b.id).slice(0, 5); }
export function memberRoleIds(member) {
  if (Array.isArray(member?.roles)) return member.roles;
  if (member?.roles?.cache && typeof member.roles.cache.keys === 'function') return [...member.roles.cache.keys()];
  return [];
}
export function memberHasAnyRole(member, roleIds) { const ids = new Set(memberRoleIds(member)); return (roleIds ?? []).filter(Boolean).some(id => ids.has(id)); }
export function canManageByRoles(member, userId, ownerId, roleIds) { return userId === ownerId || member?.id === ownerId || member?.user?.id === ownerId || memberHasAnyRole(member, roleIds); }
const delegatedInteractionPrefixes = ['community:', 'organization:', 'business:', 'staffponto:', 'jobs:', 'citylog:'];
export function isDelegatedCustomId(customId) { return delegatedInteractionPrefixes.some(prefix => String(customId ?? '').startsWith(prefix)); }
