import { readdir } from "node:fs/promises"

export async function push(dir, { region, retries = 3 }) {
  const files = await readdir(dir)
  for (const file of files) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (await upload(file, region)) break
    }
  }
}

async function upload(file, region) {
  const res = await fetch(`https://${region}.artifacts.example/${file}`, { method: "PUT" })
  return res.ok
}
