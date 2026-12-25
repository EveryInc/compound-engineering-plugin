import { supplierToken } from "./config.js"

const SUPPLIER_TIMEOUT_MS = 3_000

export async function supplierPrice(sku) {
  const response = await fetch(`${process.env.SUPPLIER_URL}/prices/${sku}`, {
    headers: { authorization: `Bearer ${supplierToken}` },
    signal: AbortSignal.timeout(SUPPLIER_TIMEOUT_MS),
  })
  return (await response.json()).cents
}
