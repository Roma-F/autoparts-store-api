export function normalizeSku(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function normalizeVin(value: string): string {
  return value.trim().toUpperCase();
}

export function nowIso(): string {
  return new Date().toISOString();
}
