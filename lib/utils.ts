import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Parse a bot timestamp. The bots serialize naive UTC datetimes ("2026-09-28T12:00:00",
 * no offset), which `new Date()` would read as LOCAL time — so treat an offset-less
 * string as UTC. Strings that already carry "Z" or "±HH:MM" pass through untouched.
 */
export function parseBotDate(iso: string): Date {
  return new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`)
}
