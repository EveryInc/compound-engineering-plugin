/** Decimal text to whole cents, half away from zero. */
export function toCents(text) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) throw new Error(`bad amount: ${text}`)
  const [, sign, whole, fraction = ""] = match
  const digits = (fraction + "000").slice(0, 3)
  let cents = Number(whole) * 100 + Number(digits.slice(0, 2))
  if (Number(digits[2]) >= 5) cents += 1
  return sign && cents ? -cents : cents
}
