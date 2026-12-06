// Business time zone (handover section 4, confirmed by the owner).
export const TIME_ZONE = 'Asia/Karachi'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function partsInKarachi(d: Date) {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(d)
  const get = (t: string) => Number(p.find((x) => x.type === t)!.value)
  return { year: get('year'), month: get('month'), day: get('day') }
}

/** Today's date in Karachi as YYYY-MM-DD. */
export function todayIso(now = new Date()): string {
  const { year, month, day } = partsInKarachi(now)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** A date as 12 Sep 2024. Accepts YYYY-MM-DD or a Date (shown in Karachi time). */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return ''
  const { year, month, day } =
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)), day: Number(value.slice(8, 10)) }
      : partsInKarachi(new Date(value))
  return `${day} ${MONTHS[month - 1]} ${year}`
}

/** A date as Saturday 6 December 2026, in Karachi time. */
export function formatLongDate(d: Date = new Date()): string {
  const { year, month, day } = partsInKarachi(d)
  const weekday = DAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return `${weekday} ${day} ${MONTHS_LONG[month - 1]} ${year}`
}
