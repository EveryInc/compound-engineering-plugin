import { postEntry } from "./ledger.js"

export async function adjust(accountId, cents, reason) {
  await postEntry(accountId, cents, `adjustment: ${reason}`)
}
