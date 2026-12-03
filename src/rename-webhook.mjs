// Secured local webhook for changing Discord nicknames from trusted FiveM resources.
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';

export function startRenameWebhook({ token, host = '127.0.0.1', port = 30129, onRename }) {
  if (!token) {
    console.log('[Rename webhook] Desativado: defina RENAME_WEBHOOK_TOKEN para habilitar.');
    return { close: callback => callback?.() };
  }
  if (String(token).length < 32) throw Error('RENAME_WEBHOOK_TOKEN deve ter pelo menos 32 caracteres.');
  let requests = 0;
  let windowStarted = Date.now();
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (Date.now() - windowStarted >= 60000) { requests = 0; windowStarted = Date.now(); }
    if (++requests > 60) { res.writeHead(429).end('rate limited'); return; }
    if (req.method !== 'POST' || req.url !== '/api/rename') { res.writeHead(404).end(); return; }
    const authorization = String(req.headers.authorization ?? '');
    const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const left = Buffer.from(supplied);
    const right = Buffer.from(String(token));
    if (left.length !== right.length || !timingSafeEqual(left, right)) { res.writeHead(401).end('unauthorized'); return; }
    try {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (Buffer.byteLength(raw) > 8192) throw Error('payload too large');
      }
      const data = JSON.parse(raw);
      const discordId = String(data.discordId ?? '');
      const nickname = String(data.nickname ?? '').normalize('NFC').trim();
      if (!/^\d{17,20}$/.test(discordId)) throw Error('discordId inválido');
      if (!nickname || nickname.length > 32 || /[\r\n\0]/.test(nickname)) throw Error('nickname inválido (1 a 32 caracteres)');
      const result = await onRename({ discordId, nickname });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ ok: true, ...result }));
    } catch (error) {
      const status = error.message === 'Discord ainda não conectado' ? 503 : 400;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ ok: false, error: error.message.slice(0, 180) }));
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  server.listen(Number(port), host, () => console.log(`[Rename webhook] Ativo em ${host}:${port}/api/rename`));
  server.on('error', error => console.error('[Rename webhook] Falha no servidor:', error.code ?? error.name));
  return server;
}
