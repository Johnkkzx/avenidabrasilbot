// Ticket access policy. These rules control Discord channel visibility only.
export const ticketCategoryKeys = Object.freeze({
  suporte: 'suporte',
  financeiro: 'financeiro',
  recurso_banimento: 'recurso_banimento',
  denuncia: 'denuncia',
  denuncia_staff: 'denuncia_staff',
  parceria: 'parceria'
});

export function managementRoleIds(roles = {}) {
  // Cargos com permissões administrativas comuns conforme configuração do proprietário.
  return [roles.director, roles.coordinator, roles.supervisor, roles.admin].filter(Boolean);
}

export function supervisorAndAboveRoleIds(roles = {}) {
  // Ordem definida pelo servidor: Diretor > Coordenador > Supervisor > Administrador.
  return [roles.director, roles.coordinator, roles.supervisor].filter(Boolean);
}

export function ticketCategoryId(kind, channels = {}) {
  const key = ticketCategoryKeys[kind];
  return (key && channels.ticketCategories?.[key]) || channels.ticketCategory || null;
}

export function staffPointRoleIds(roles = {}) {
  return [...new Set([roles.staffPoint,roles.director,roles.coordinator,roles.supervisor,roles.admin,roles.moderator,roles.support,roles.apprentice,...(roles.staff??[])].filter(Boolean))];
}

export function ticketStaffRoleIds(kind, roles = {}) {
  const management = supervisorAndAboveRoleIds(roles);
  if (kind === 'financeiro') return [...new Set([...management, roles.finance].filter(Boolean))];
  if (kind === 'denuncia_staff' || kind === 'parceria') return [...new Set(management)];
  return [...new Set([...management, ...staffPointRoleIds(roles)])];
}

export function canAccessTicketRole(roleIds, kind, roles = {}) {
  const allowed = new Set(ticketStaffRoleIds(kind, roles));
  return (roleIds ?? []).some(id => allowed.has(id));
}

export function isRestrictedTicketHistory(kind) {
  return ['financeiro', 'denuncia_staff', 'parceria'].includes(kind);
}

export function generalLogRoleIds(roles = {}) {
  // Histórico financeiro foi definido pelo proprietário como Direção e Administração.
  return [roles.director, roles.admin].filter(Boolean);
}
