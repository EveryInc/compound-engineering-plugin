import { pool } from "../db.js"

export async function postEntry(accountId, cents, memo) {
  await pool.query("INSERT INTO ledger_entries (account_id, cents, memo) VALUES ($1, $2, $3)", [accountId, cents, memo])
}

export async function reverseEntry(entry, memo) {
  await postEntry(entry.accountId, -entry.cents, memo)
}
