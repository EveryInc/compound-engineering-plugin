import { reverseEntry } from "./ledger.js"

export async function refund(entry) {
  await reverseEntry(entry, `refund of entry ${entry.id}`)
}
