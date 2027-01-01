const CARRIER_TIMEOUT_MS = 3_000

export async function ratesFor(parcel) {
  const response = await fetch(`${process.env.CARRIER_URL}/rates?grams=${parcel.grams}`, {
    signal: AbortSignal.timeout(CARRIER_TIMEOUT_MS),
  })
  return response.json()
}
