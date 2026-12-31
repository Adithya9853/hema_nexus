import { useState } from 'react'
import { Barcode, Download } from 'lucide-react'
import { barcode, isPatientCode } from './barcode'
import type { Demographics } from './reference'
type PatientLabel = Demographics & { name: string; patientId: string }
const summary = ({ age, sex }: PatientLabel) =>
  [
    sex === 'Female'
      ? 'F'
      : sex === 'Male'
        ? 'M'
        : sex === 'Other'
          ? 'Other'
          : '—',
    age == null ? '—' : age + ' Y',
  ].join('   ')
export function Stripes({ id }: { id: string }) {
  if (!isPatientCode(id)) return null
  const { bars, width } = barcode(id)
  return (
    <svg
      className="stripes"
      role="img"
      aria-label={'Patient barcode ' + id}
      viewBox={'0 0 ' + width + ' 47'}
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width={width} height="47" fill="white" />
      {bars.map(([x, w]) => (
        <rect x={x} y="4" width={w} height="39" fill="black" key={x} />
      ))}
    </svg>
  )
}
async function download(p: PatientLabel, many: boolean) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const mm = 72 / 25.4,
    w = 76 * mm,
    h = 38 * mm
  const page = doc.addPage(many ? [210 * mm, 297 * mm] : [w, h])
  const font = await doc.embedFont(StandardFonts.HelveticaBold)
  const allowed = new Set(font.getCharacterSet())
  const { bars, width } = barcode(p.patientId)
  const dx = many ? (page.getWidth() - w) / 2 : 0
  for (let i = 0; i < (many ? 6 : 1); i++) {
    const dy = many ? (page.getHeight() - 6 * h) / 2 + h * i : 0
    if (many)
      page.drawRectangle({
        x: dx,
        y: dy,
        width: w,
        height: h,
        color: rgb(1, 1, 1),
        borderColor: rgb(0.4, 0.45, 0.51),
        borderWidth: 0.35,
        borderOpacity: 0.45,
      })
    const scale = (w - 12) / width
    for (const [x, b] of bars)
      page.drawRectangle({
        x: dx + 6 + x * scale,
        y: dy + 55,
        width: b * scale,
        height: 39,
      })
    const line = (
      str: string,
      x: number,
      y: number,
      size: number,
      max: number,
    ) => {
      const text = Array.from(str, (c) =>
        allowed.has(c.codePointAt(0)!) ? c : '?',
      ).join('')
      page.drawText(text, {
        font,
        x: dx + x,
        y: dy + y,
        size: Math.min(size, max / font.widthOfTextAtSize(text, 1)),
      })
    }
    line(p.patientId, 15, 41, 10, 129)
    line(summary(p), 150, 41, 10, w - 163)
    const name = p.name.toUpperCase()
    if (
      font.widthOfTextAtSize(
        Array.from(name, (c) =>
          allowed.has(c.codePointAt(0)!) ? c : '?',
        ).join(''),
        9,
      ) >
      w - 30
    ) {
      const split = Math.ceil(name.length / 2)
      line(name.slice(0, split), 15, 26, 10, w - 30)
      line(name.slice(split), 15, 14, 10, w - 30)
    } else line(name, 15, 20, 12, w - 30)
  }
  const href = URL.createObjectURL(
    new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' }),
  )
  const link = document.createElement('a')
  link.href = href
  link.download = many ? 'Hema-Nexus-6-labels.pdf' : 'Hema-Nexus-label.pdf'
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 60000)
}
export function Labels(p: PatientLabel) {
  const [state, set] = useState('')
  if (!isPatientCode(p.patientId)) return null
  async function save(many: boolean) {
    set('Saving…')
    try {
      await download(p, many)
      set('')
    } catch {
      set('Could not save. Try again.')
    }
  }
  return (
    <details className="patientLabels">
      <summary>
        <Barcode size={20} /> Barcode labels
      </summary>
      <div className="paperLabel">
        <Stripes id={p.patientId} />
        <div>
          <b>{p.patientId}</b>
          <span>{summary(p)}</span>
        </div>
        <strong>{p.name.toUpperCase()}</strong>
      </div>
      <div className="labelActions">
        {[false, true].map((many) => (
          <button
            key={+many}
            type="button"
            className="soft"
            disabled={state === 'Saving…'}
            onClick={() => save(many)}
          >
            <Download size={16} />
            {many ? '6 labels · A4' : '1 label · PDF'}
          </button>
        ))}
      </div>
      {state && <small role="status">{state}</small>}
      <small>
        Print at actual size (76 × 38 mm). The bars contain only the permanent
        ID. Keep printed details private. A fresh PIN is required for access.
      </small>
    </details>
  )
}
