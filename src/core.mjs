export class KeyLock {
  #tails=new Map();
  async run(key, fn) {
    const previous=this.#tails.get(key) ?? Promise.resolve();
    let release;
    const current=new Promise(resolve=>{release=resolve;});
    this.#tails.set(key,current);
    await previous;
    try {return await fn();} finally {
      release();
      if(this.#tails.get(key)===current) this.#tails.delete(key);
    }
  }
}

export class WorkQueue {
  constructor(concurrency=2, maxPending=500) {this.concurrency=concurrency;this.maxPending=maxPending;this.active=0;this.pending=[];}
  run(fn) {
    if(this.pending.length>=this.maxPending) return Promise.reject(Error('Servidor ocupado. Tente novamente em alguns segundos.'));
    return new Promise((resolve,reject)=>{this.pending.push({fn,resolve,reject});this.pump();});
  }
  pump() {
    while(this.active<this.concurrency && this.pending.length) {
      const task=this.pending.shift();this.active++;
      Promise.resolve().then(task.fn).then(task.resolve,task.reject).finally(()=>{this.active--;this.pump();});
    }
  }
}
export function mayClose(roleIds, roles, kind) {
  const management=['denuncia_staff','parceria','financeiro'].includes(kind)
    ?[roles.director,roles.coordinator,roles.supervisor].filter(Boolean)
    :[roles.director,roles.coordinator,roles.supervisor,roles.admin].filter(Boolean);
  const category=kind==='financeiro'?[roles.finance]:['denuncia_staff','parceria'].includes(kind)?[]:[roles.staffPoint,roles.moderator,roles.support,roles.apprentice,...(roles.staff??[])];
  return [...management,...category].filter(Boolean).some(id=>roleIds.includes(id));
}
export function mayReview(roleIds, roles) {return [roles.director,roles.coordinator,roles.supervisor,roles.admin].filter(Boolean).some(id=>roleIds.includes(id));}
export function reviewWindow(applications) {
  return applications.filter(a=>['pending','reviewing','processing'].includes(a.status)).sort((a,b)=>a.id-b.id).slice(0,5);
}

// Discord interactions can expose member roles either as a GuildMember cache
// or as the raw array returned by the interaction payload. Accept both forms
// so component handlers do not need an extra REST request before acknowledging.
export function memberRoleIds(member) {
  if (Array.isArray(member?.roles)) return member.roles;
  if (member?.roles?.cache && typeof member.roles.cache.keys === 'function') {
    return [...member.roles.cache.keys()];
  }
  return [];
}

export function memberHasAnyRole(member, roleIds) {
  const ids = new Set(memberRoleIds(member));
  return (roleIds ?? []).filter(Boolean).some(id => ids.has(id));
}

export function canManageByRoles(member, userId, ownerId, roleIds) {
  return userId === ownerId || member?.id === ownerId || member?.user?.id === ownerId || memberHasAnyRole(member, roleIds);
}


const delegatedInteractionPrefixes=['community:','organization:','business:','staffponto:','jobs:','citylog:'];
export function isDelegatedCustomId(customId) {
  return delegatedInteractionPrefixes.some(prefix=>String(customId??'').startsWith(prefix));
}

// Safe guard for Discord.js channel-like values (fetch(undefined) may return a Collection).
export function isSendableTextChannel(channel) {
  try {
    return Boolean(channel && typeof channel.isTextBased === 'function' && channel.isTextBased() && typeof channel.send === 'function');
  } catch {
    return false;
  }
}
