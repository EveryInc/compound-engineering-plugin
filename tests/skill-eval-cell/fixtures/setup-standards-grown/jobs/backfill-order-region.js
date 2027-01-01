export async function backfillOrderRegion(db, batchSize = 500) {
  let updated
  do {
    updated = await db.query(
      "UPDATE orders SET region = customers.region FROM customers WHERE orders.customer_id = customers.id AND orders.id IN (SELECT id FROM orders WHERE region IS NULL LIMIT $1)",
      [batchSize],
    )
  } while (updated.rowCount > 0)
}
