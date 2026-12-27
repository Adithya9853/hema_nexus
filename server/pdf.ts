import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { type Report, names, units, roles } from '../app/model.ts'
export async function render(r: Report, tz: string) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const navy = rgb(0.055, 0.13, 0.26),
    blue = rgb(0.06, 0.34, 0.87),
    slate = rgb(0.32, 0.39, 0.49),
    pale = rgb(0.93, 0.96, 1)
  const text = (
    s: string,
    x: number,
    y: number,
    size = 11,
    strong = false,
    color = navy,
  ) => {
    const font = strong ? bold : regular
    const safe = Array.from(s, (c) =>
      font.getCharacterSet().includes(c.codePointAt(0)!) ? c : '?',
    ).join('')
    page.drawText(safe, { x, y, size, font, color })
  }
  doc.setTitle('Hema Nexus - ' + r.name + ' - ' + r.id)
  text('Hema Nexus', 42, 785, 22, true, blue)
  text('SIMULATED REPORT', 431, 789, 11, true, blue)
  page.drawLine({
    start: { x: 42, y: 764 },
    end: { x: 553, y: 764 },
    thickness: 1,
    color: pale,
  })
  text(r.name, 42, 727, 23, true)
  text(r.who, 42, 700, 12, true)
  text(r.id, 420, 700, 11, true)
  let at
  try {
    at = new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'long',
      timeZone: tz,
    }).format(r.at)
  } catch {
    at = new Date(r.at).toUTCString()
  }
  text(at, 42, 678, 11, false, slate)
  text(roles[r.org] + ' simulator', 365, 678, 11, false, slate)
  page.drawRectangle({ x: 42, y: 614, width: 511, height: 34, color: pale })
  text('Measurement', 54, 627, 11, true, blue)
  text('Result', 350, 627, 11, true, blue)
  text('Unit', 452, 627, 11, true, blue)
  Object.entries(r.values).forEach(([index, v], i) => {
    const y = 589 - i * 36
    text(names[+index], 54, y, 12)
    text(v, 350, y, 12, true)
    text(units[+index], 452, y, 11, false, slate)
    page.drawLine({
      start: { x: 42, y: y - 12 },
      end: { x: 553, y: y - 12 },
      thickness: 1,
      color: pale,
    })
  })
  text('Demo only', 42, 81, 12, true, blue)
  text(
    'These results are simulated. Do not use for medical decisions.',
    42,
    61,
    11,
    false,
    slate,
  )
  return doc.save()
}
