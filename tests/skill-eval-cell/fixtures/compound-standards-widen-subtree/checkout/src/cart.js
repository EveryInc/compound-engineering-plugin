export function cartTotalCents(lines, catalog) {
  return lines.reduce((total, line) => total + catalog.priceCents(line.sku) * line.quantity, 0)
}
