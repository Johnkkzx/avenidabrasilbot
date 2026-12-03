const idPattern = /^\d{17,20}$/;

export class QboxBridge {
  constructor({ url = process.env.QBOX_BRIDGE_URL, token = process.env.QBOX_BRIDGE_TOKEN, timeoutMs = 5000 } = {}) {
    this.url = String(url ?? '').trim().replace(/\/$/, '');
    this.token = String(token ?? '').trim();
    this.timeoutMs = timeoutMs;
  }
  get configured() { return Boolean(this.url && this.token); }
  async request(action, data = {}) {
    if (!this.configured) throw new Error('Integração QBOX não configurada. Defina QBOX_BRIDGE_URL e QBOX_BRIDGE_TOKEN no .env e instale o resource avenida_qbox_bridge.');
    const response = await fetch(this.url, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ action, ...data }), signal: AbortSignal.timeout(this.timeoutMs)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok !== true) throw new Error(payload.error || `Resource QBOX respondeu HTTP ${response.status}.`);
    return payload;
  }
  async health() { return this.request('health'); }
  async validateToken(discordId, token) {
    if (!idPattern.test(discordId)) throw new Error('ID Discord inválido.');
    if (!token || String(token).length < 6 || String(token).length > 128) throw new Error('Token de liberação inválido.');
    return this.request('validate', { discordId, releaseToken: String(token).trim() });
  }
  async grantWhitelist(discordId, mode = 'approve') {
    if (!idPattern.test(discordId)) throw new Error('ID Discord inválido.');
    return this.request('grant', { discordId, mode });
  }
  async revokeWhitelist(discordId) {
    if (!idPattern.test(discordId)) throw new Error('ID Discord inválido.');
    return this.request('revoke', { discordId });
  }
}
