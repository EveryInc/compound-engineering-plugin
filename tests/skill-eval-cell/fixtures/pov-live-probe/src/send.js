export async function sendAll(refunds, { url, key }) {
  for (const refund of refunds) {
    const res = await fetch(`${url}/refunds`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(refund),
    })
    if (!res.ok) throw new Error(`refund ${refund.id}: ${res.status}`)
  }
}
