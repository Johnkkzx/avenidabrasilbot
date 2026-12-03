// Resolve default, database and environment settings without letting defaults
// overwrite persistent owner changes on every restart.
export function buildRuntimeConfig(defaults, saved = {}, roleOverrides = {}, channelOverrides = {}, extraStaffIds = []) {
  const savedRoles = saved.roles ?? {};
  const savedChannels = saved.channels ?? {};
  const validStaffIds = [...extraStaffIds, ...(savedRoles.staff ?? [])].filter(id => /^\d{17,20}$/.test(String(id)));
  return {
    ...defaults,
    ...saved,
    roles: {
      ...(defaults.roles ?? {}),
      ...savedRoles,
      ...Object.fromEntries(Object.entries(roleOverrides).filter(([, value]) => Boolean(value))),
      staff: [...new Set(validStaffIds)]
    },
    channels: {
      ...(defaults.channels ?? {}),
      ...savedChannels,
      ...Object.fromEntries(Object.entries(channelOverrides).filter(([, value]) => Boolean(value))),
      ticketCategories: {
        ...(defaults.channels?.ticketCategories ?? {}),
        ...(savedChannels.ticketCategories ?? {})
      }
    }
  };
}
