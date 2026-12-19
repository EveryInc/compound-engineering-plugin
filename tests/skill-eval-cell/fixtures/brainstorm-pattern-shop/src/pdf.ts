import { PDFDocument } from "pdf-lib"

export async function renderPiece(points: Array<[number, number]>) {
  const doc = await PDFDocument.create()
  doc.addPage()
  return doc.save()
}
