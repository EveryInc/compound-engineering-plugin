import { chargeInvoice } from "./charge.js"

export async function retryFailed(provider, invoices) {
  for (const invoice of invoices) {
    if (invoice.status === "failed") await chargeInvoice(provider, invoice)
  }
}
