import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * Merges Tailwind CSS class names safely while resolving conflicting utilities.
 * @param {...import('clsx').ClassValue} inputs
 * @returns {string}
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs))
}

/**
 * Formats a runtime in minutes into compact hours/minutes (e.g., "2h 46m").
 * @param {number|undefined|null} minutes
 * @returns {string}
 */
export function formatRuntime(minutes) {
  if (!minutes || Number.isNaN(minutes)) return ''
  const hrs = Math.floor(minutes / 60)
  const mins = minutes % 60
  if (hrs === 0) return `${mins}m`
  return `${hrs}h ${mins}m`
}

/**
 * Extracts a four-digit release year from a date string or year string.
 * @param {string|number|undefined|null} dateValue
 * @returns {string}
 */
export function formatReleaseYear(dateValue) {
  if (!dateValue) return 'TBA'
  const str = String(dateValue)
  if (/^\d{4}$/.test(str)) return str
  const date = new Date(str)
  if (Number.isNaN(date.getTime())) return str
  return String(date.getFullYear())
}
