const TAX_TIMEOUT_MS = 2_000

export async function taxFor(order) {
  const response = await fetch(`${process.env.TAX_URL}/quote`, {
    method: "POST",
    body: JSON.stringify({ region: order.region, cents: order.subtotalCents }),
    signal: AbortSignal.timeout(TAX_TIMEOUT_MS),
  })
  return (await response.json()).taxCents
}
