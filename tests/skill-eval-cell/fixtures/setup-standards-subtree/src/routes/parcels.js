import { Router } from "express"
import { pool } from "../db.js"

export const parcelRoutes = Router()

function utcDay(date) {
  return date.toISOString().slice(0, 10)
}

parcelRoutes.get("/:id/eta", async (req, res) => {
  const { rows } = await pool.query("SELECT eta FROM parcels WHERE id = $1", [req.params.id])
  if (!rows[0]) return res.status(404).end()
  res.json({ day: utcDay(rows[0].eta) })
})

parcelRoutes.post("/:id/events", async (req, res) => {
  console.log({ parcelId: req.params.id, event: req.body.type })
  await pool.query("INSERT INTO parcel_events (parcel_id, type, payload) VALUES ($1, $2, $3)", [
    req.params.id,
    req.body.type,
    req.body,
  ])
  res.status(202).end()
})
