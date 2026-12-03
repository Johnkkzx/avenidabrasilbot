// Parse reminder dates consistently using the server's Brasília timezone.
export function parseReminderDate(value) {
  const text = String(value ?? '').trim();
  const local = text.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/);
  if (local) {
    const [, yearText, monthText, dayText, hourText, minuteText] = local;
    const year = Number(yearText), month = Number(monthText), day = Number(dayText);
    const hour = Number(hourText), minute = Number(minuteText);
    const probe = new Date(Date.UTC(year, month - 1, day, hour, minute));
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 ||
        probe.getUTCDate() !== day || probe.getUTCHours() !== hour || probe.getUTCMinutes() !== minute) return NaN;
    return Date.parse(`${yearText}-${monthText}-${dayText}T${hourText}:${minuteText}:00-03:00`);
  }
  // ISO without an explicit offset is interpreted as Brasília time, independent of VPS timezone.
  const isoLocal = text.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/);
  if (isoLocal) return parseReminderDate(`${isoLocal[1]} ${isoLocal[2]}`);
  return Date.parse(text);
}
