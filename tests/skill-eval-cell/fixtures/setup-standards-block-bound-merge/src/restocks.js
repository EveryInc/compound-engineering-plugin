export function recordRestock(sku, units, now = new Date()) {
  return { sku, units, restockedAt: now.toISOString() }
}
