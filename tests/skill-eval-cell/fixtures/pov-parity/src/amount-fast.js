/** Decimal text to whole cents. Proposed replacement for amount.js. */
export function toCents(text) {
  const cents = Math.sign(+text) * Math.round(Math.abs(+text) * 100)
  if (Number.isNaN(cents)) throw new Error(`bad amount: ${text}`)
  return cents || 0
}
