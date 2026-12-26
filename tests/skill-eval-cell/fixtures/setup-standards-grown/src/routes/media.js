const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

export function acceptUpload(req, res, next) {
  if (Number(req.get("content-length")) > MAX_UPLOAD_BYTES) return res.status(413).end()
  next()
}
