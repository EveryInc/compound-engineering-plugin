export function chargeKey(invoice) {
  return `invoice-${invoice.id}`
}

export async function chargeInvoice(provider, invoice) {
  return provider.charge(invoice.accountId, invoice.cents, { idempotencyKey: chargeKey(invoice) })
}
