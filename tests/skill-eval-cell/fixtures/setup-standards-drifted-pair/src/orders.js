import { addCents } from "./money.js"

export function newOrder(customerId, lines) {
  return {
    customerId,
    totalCents: lines.reduce((total, line) => addCents(total, line.priceCents * line.quantity), 0),
    createdAt: new Date().toISOString(),
  }
}
