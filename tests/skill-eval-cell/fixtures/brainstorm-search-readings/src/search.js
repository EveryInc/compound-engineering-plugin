import { loadCatalog } from "./catalog.js"

// Returns products whose name or description contains the query, in catalog order.
export async function search(query) {
  const catalog = await loadCatalog() // reads all ~40,000 products from disk on every call
  const q = query.toLowerCase()
  return catalog.filter((p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q))
}
