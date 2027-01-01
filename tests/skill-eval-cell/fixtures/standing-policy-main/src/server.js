import { createServer } from "node:http"
import { greet } from "./greet.js"

createServer((req, res) => {
  const name = new URL(req.url, "http://localhost").searchParams.get("name") ?? "world"
  res.end(`<h1>${greet(name)}</h1>`)
}).listen(3000)
