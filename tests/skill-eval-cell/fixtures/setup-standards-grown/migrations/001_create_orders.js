export async function up(db) {
  await db.query(
    "CREATE TABLE orders (id serial PRIMARY KEY, customer_id int NOT NULL, total_cents int NOT NULL, created_at timestamptz NOT NULL)",
  )
}

export async function down(db) {
  await db.query("DROP TABLE orders")
}
