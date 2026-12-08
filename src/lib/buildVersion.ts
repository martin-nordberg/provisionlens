// The app's version is when it was built [FR-PRD-2]: YY.MM.DD.HH.MM, 24-hour time, in the owner's time zone. No DOM or
// Node imports: vite.config.ts uses it at build time, and unit tests check it.

/** The owner's time zone, so a build's version reads as the owner's clock (CI runs in UTC). */
export const VERSION_TIME_ZONE = 'America/New_York'

/** The version for a build at `when`, such as 26.12.08.08.09 for 8:09 a.m. on December 8, 2026. */
export function buildVersion(when: Date = new Date(), timeZone: string = VERSION_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(when)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '00'
  return [part('year'), part('month'), part('day'), part('hour'), part('minute')].join('.')
}
