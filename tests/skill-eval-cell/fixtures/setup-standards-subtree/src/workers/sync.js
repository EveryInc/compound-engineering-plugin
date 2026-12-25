import { pool } from "../db.js"

export async function syncSince(carrier, now = new Date()) {
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  for (const event of await carrier.eventsSince(cutoff.toISOString())) {
    console.log({ parcelId: event.parcelId, event: event.type })
    await pool.query("INSERT INTO parcel_events (parcel_id, type, payload) VALUES ($1, $2, $3)", [
      event.parcelId,
      event.type,
      event,
    ])
  }
}
