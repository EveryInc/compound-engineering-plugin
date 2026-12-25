export async function up(db) {
  await db.query("ALTER TABLE orders ADD COLUMN region text")
}

export async function down(db) {
  await db.query("ALTER TABLE orders DROP COLUMN region")
}
