const STOCK_DEADLINE_MS = 2_000

export function stockFor(stockGrpc, sku) {
  return new Promise((resolve, reject) => {
    stockGrpc.getStock({ sku }, { deadline: Date.now() + STOCK_DEADLINE_MS }, (error, reply) => {
      if (error) reject(error)
      else resolve(reply.available)
    })
  })
}
