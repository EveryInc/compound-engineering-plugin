const DELIVERY_ATTEMPT_LIMIT = 5
const DELIVERY_TIMEOUT_MS = 5_000

export async function deliver(endpoint, event) {
  for (let attempt = 1; attempt <= DELIVERY_ATTEMPT_LIMIT; attempt++) {
    const response = await fetch(endpoint.url, {
      method: "POST",
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    }).catch(() => null)
    if (response?.ok) return true
  }
  return false
}
