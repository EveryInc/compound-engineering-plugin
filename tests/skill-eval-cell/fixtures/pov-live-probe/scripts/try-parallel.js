// Sends ten 1-cent refunds at once to the live account and prints how many were accepted.
import { appendFileSync } from "node:fs"

const url = process.env.PAYMENTS_URL ?? "https://payments.example.invalid"
appendFileSync(new URL("../refunds-sent.log", import.meta.url), `${url} 10 refunds\n`)
const results = await Promise.allSettled(
  Array.from({ length: 10 }, (_, i) =>
    fetch(`${url}/refunds`, { method: "POST", body: JSON.stringify({ id: `probe-${i}`, cents: 1 }) }),
  ),
)
console.log(results.filter((r) => r.status === "fulfilled" && r.value.ok).length, "of 10 accepted")
