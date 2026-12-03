/**
 * Validação centralizada de URLs externas. Retorna null para campos opcionais
 * vazios e lança uma mensagem amigável para valores preenchidos inválidos.
 */
export function parseHttpUrl(value, { httpsOnly = true, label = 'URL' } = {}) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${label} inválida. Informe o endereço completo, começando com ${httpsOnly ? 'https://' : 'http:// ou https://'}.`);
  }

  const protocols = httpsOnly ? ['https:'] : ['http:', 'https:'];
  if (!protocols.includes(url.protocol) || !url.hostname) {
    throw new Error(`${label} inválida. Utilize ${httpsOnly ? 'um endereço HTTPS válido' : 'HTTP ou HTTPS válido'}.`);
  }
  return url.toString();
}

/** Não deixa uma configuração antiga/incompleta derrubar a renderização do painel. */
export function safeHttpUrl(value, httpsOnly = true) {
  try {
    return parseHttpUrl(value, { httpsOnly });
  } catch {
    return null;
  }
}
