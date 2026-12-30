/** Number of pages needed to show `total` items, `size` per page. An empty list has one page. */
export function pageCount(total, size) {
  if (size <= 0) throw new RangeError("size must be positive")
  return Math.max(1, Math.floor(total / size))
}

/** The slice of `items` on `page`, counted from 1. */
export function pageItems(items, page, size) {
  const start = (page - 1) * size
  return items.slice(start, start + size)
}
