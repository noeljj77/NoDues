const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "18 Dec", in the phone's time zone. Written out by hand because Intl's
 * short month differs between browsers for en-IN (Sep or Sept).
 */
export function formatDayMonth(date: Date): string {
  return `${String(date.getDate())} ${MONTHS[date.getMonth()] ?? ''}`;
}

/** "18 Dec 2026", for dates that may be from another year. */
export function formatDayMonthYear(date: Date): string {
  return `${formatDayMonth(date)} ${String(date.getFullYear())}`;
}
