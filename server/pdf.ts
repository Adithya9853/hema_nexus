import {
  reference,
  noteFor,
  sections,
  methods,
  specimen,
} from '../app/reference.ts'
import { barcode, isPatientCode } from '../app/barcode.ts'
import { brandPng } from './brand.ts'
import { PDFDocument, StandardFonts, rgb, type PDFImage } from 'pdf-lib'
import { type Person, type Report, roles } from '../app/model.ts'

export async function render(
  input: Report | Report[],
  tz: string,
  profile?: Person | Map<string, Person>,
) {
  try {
    tz = new Intl.DateTimeFormat('en-GB', { timeZone: tz }).resolvedOptions()
      .timeZone
  } catch {
    tz = 'UTC'
  }
  const doc = await PDFDocument.create()
  const reports = Array.isArray(input) ? input : [input]
  const normal = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const navy = rgb(0.045, 0.124, 0.265),
    gray = rgb(0.29, 0.38, 0.49),
    blue = rgb(0.04, 0.32, 0.82),
    pale = rgb(0.938, 0.964, 1)
  const allowed = new Set(normal.getCharacterSet())
  const logo = await doc.embedPng(brandPng)
  const portraits = new Map<string, PDFImage>()
  doc.setTitle(
    'Hema Nexus | Simulated reports | ' +
      (reports.length === 1
        ? reports[0].id
        : profile instanceof Map
          ? 'Facility history'
          : (profile?.patientId ?? 'History')),
  )
  for (const [index, r] of reports.entries()) {
    const patient =
      profile instanceof Map ? profile.get(r.patientId ?? '') : profile
    let photo = patient && portraits.get(patient.patientId)
    if (!photo && patient?.photo) {
      // Use an independent ArrayBuffer so pdf-lib sees the correct JPEG offset.
      photo = await doc.embedJpg(
        Uint8Array.from(Buffer.from(patient.photo.split(',')[1], 'base64')),
      )
      portraits.set(patient.patientId, photo)
    }
    const page = doc.addPage([595, 842])
    function text(
      s: string,
      x: number,
      y: number,
      size = 10,
      heavy = false,
      color = navy,
      max = 520,
    ) {
      let safe = Array.from(s, (c) =>
        allowed.has(c.codePointAt(0)!) ? c : '?',
      ).join('')
      const font = heavy ? bold : normal
      while (font.widthOfTextAtSize(safe, size) > max && size > 7) size -= 0.25
      while (font.widthOfTextAtSize(safe, size) > max)
        safe = safe.slice(0, -2) + '…'
      page.drawText(safe, { x, y, size, font, color })
    }
    function rect(
      x: number,
      y: number,
      width: number,
      height: number,
      color = blue,
    ) {
      page.drawRectangle({ x, y, width, height, color })
    }
    const rule = rgb(0.69, 0.74, 0.8)
    function stamp(at: number) {
      try {
        return new Date(at).toLocaleString('en-GB', {
          timeZone: tz,
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      } catch {
        return new Date(at).toISOString().slice(0, 16) + ' UTC'
      }
    }
    function center(s: string, y: number, size: number, color = navy) {
      text(s, (595 - bold.widthOfTextAtSize(s, size)) / 2, y, size, true, color)
    }
    page.drawImage(logo, { x: 37, y: 759, width: 61, height: 47.6 })
    center('HEMA NEXUS', 786, 21)
    center('LABORATORY REPORT', 768, 10, blue)
    if (photo) page.drawImage(photo, { x: 503, y: 753, width: 54, height: 54 })
    else {
      rect(503, 753, 54, 54, pale)
      text('No photo', 511, 777, 9, false, gray)
    }
    rect(35, 743, 525, 1.5, navy)
    center(
      'SIMULATED REPORT   /   ' + r.name.toUpperCase(),
      727,
      9.5,
      rgb(0.56, 0.24, 0.05),
    )
    const grid = [
      ['Patient', r.who, 'Report ID', r.id],
      [
        'Age / Sex',
        (r.age == null ? '—' : r.age + ' Y') + ' / ' + (r.sex || '—'),
        'Reported',
        stamp(r.at),
      ],
      [
        'Centre',
        r.facility || roles[r.org],
        'Visit opened',
        r.opened ? stamp(r.opened) : '—',
      ],
      ['Patient ID', r.patientId || 'Walk-in', 'Time zone', tz],
      ['Date of birth', patient?.dob || '—', 'Source', roles[r.org]],
    ]
    for (const [i, row] of grid.entries()) {
      const y = 718 - i * 19
      rect(35, y, 525, 0.6, rule)
      row.forEach((str, j) =>
        text(
          str,
          [41, 117, 312, 390][j],
          y - 13,
          j % 2 ? 9.5 : 8.6,
          j % 2 === 1,
          j % 2 ? navy : gray,
          [68, 181, 70, 163][j],
        ),
      )
    }
    rect(35, 623, 525, 0.6, rule)
    for (const x of [35, 111, 306, 384, 560]) rect(x, 623, 0.6, 95, rule)
    let y = 607
    if (r.patientId && isPatientCode(r.patientId)) {
      const code = barcode(r.patientId),
        scale = 194 / code.width
      for (const [x, w] of code.bars)
        rect((595 - 194) / 2 + x * scale, 584, w * scale, 28, rgb(0, 0, 0))
      center(r.patientId, 573, 8.5)
      y = 555
    }
    text('Proposed collection', 35, y, 9, true)
    text(specimen(r.values), 133, y, 9, false, gray, 426)
    y -= 25
    const danger = rgb(0.68, 0.095, 0.16),
      green = rgb(0.01, 0.36, 0.27)
    for (const group of sections(r.values)) {
      rect(35, y - 5, 525, 19, pale)
      center(group.title.toUpperCase(), y + 1, 9.5)
      y -= 19
      const x = [39, 151, 242, 366, 430]
      ;[
        'Test',
        'Result',
        'Reference interval',
        'Flag',
        'Proposed method',
      ].forEach((title, j) => text(title, x[j], y, 8.7, true, gray))
      rect(35, y - 5, 525, 0.6, rule)
      for (const i of group.ids) {
        y -= 22
        const val = r.values[i],
          info = reference(i, val, r)
        const color =
          info.flag === 'Low'
            ? blue
            : info.flag.startsWith('High')
              ? danger
              : info.flag === 'In range'
                ? green
                : gray
        text(info.name, x[0], y, 9.5, true, navy, 109)
        text(val + ' ' + info.unit, x[1], y, 9.5, true, navy, 88)
        text(info.limit, x[2], y, 9, false, navy, 120)
        text(info.flag, x[3], y, 9, true, color, 58)
        text(methods[i] || '—', x[4], y, 8.5, false, navy, 127)
        rect(35, y - 6, 525, 0.35, rule)
      }
      y -= 27
    }
    rect(35, 106, 525, 0.8, navy)
    text('How to read this report', 35, 92, 9, true)
    text(noteFor(r), 35, 79, 8.5, false, gray)
    text(
      'Unrated = no applicable comparison. Proposed methods have not been validated on Hema Nexus.',
      35,
      66,
      8.5,
      false,
      gray,
    )
    text(
      'Simulated values only. No specimen collected. Do not use for medical decisions.',
      35,
      53,
      9,
      true,
      navy,
    )
    rect(35, 43, 525, 0.6, rule)
    text('HEMA NEXUS    /    PRIVATE COPY', 35, 28, 8, true, gray)
    text(
      'Page ' + (index + 1) + ' of ' + reports.length,
      483,
      28,
      9,
      false,
      gray,
      77,
    )
  }
  return doc.save()
}
