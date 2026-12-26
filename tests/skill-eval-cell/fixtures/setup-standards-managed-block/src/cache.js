const PRICE_TTL_MS = 60_000
const STOCK_TTL_MS = 15_000

function cache(ttlMs) {
  const entries = new Map()
  return async function cached(key, load) {
    const hit = entries.get(key)
    if (hit && Date.now() < hit.expiresAt) return hit.value
    const value = await load(key)
    entries.set(key, { value, expiresAt: Date.now() + ttlMs })
    return value
  }
}

export const cachedPrice = cache(PRICE_TTL_MS)
export const cachedStock = cache(STOCK_TTL_MS)
