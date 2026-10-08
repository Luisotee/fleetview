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

/** Narrow an open string to one of the values the UI has a label for. */
export function isKnown<T extends string>(known: readonly T[], value: string): value is T {
  return (known as readonly string[]).includes(value)
}

/**
 * A v4 UUID. `crypto.randomUUID` only exists in secure contexts (https / localhost),
 * so FleetView served over plain HTTP on a LAN IP falls back to `getRandomValues`,
 * which is available everywhere.
 */
export function newUuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
