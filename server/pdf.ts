import { brandPng } from './brand.ts'
import { PDFDocument, StandardFonts, rgb, type PDFImage } from 'pdf-lib'
import { type Person, type Report, names, units, roles } from '../app/model.ts'

export async function render(
  input: Report | Report[],
  tz: string,
  profile?: Person | Map<string, Person>,
) {
  const doc = await PDFDocument.create()
  const reports = Array.isArray(input) ? input : [input]
  const normal = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const navy = rgb(0.045, 0.124, 0.265),
    gray = rgb(0.29, 0.38, 0.49),
    blue = rgb(0.04, 0.32, 0.82),
    pale = rgb(0.938, 0.964, 1),
    white = rgb(1, 1, 1)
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
    function field(
      label: string,
      value: string,
      x: number,
      y: number,
      max: number,
    ) {
      text(label.toUpperCase(), x, y, 8, true, gray)
      text(value, x, y - 16, 11, true, navy, max)
    }

    let time
    try {
      time = new Date(r.at).toLocaleString('en-GB', {
        timeZone: tz,
        dateStyle: 'medium',
        timeStyle: 'long',
      })
    } catch {
      time = new Date(r.at).toISOString()
    }
    rect(0, 834, 595, 8)
    page.drawImage(logo, { x: 30, y: 771, width: 49, height: 38.24 })
    text('Hema', 80, 785, 24, true)
    text('Nexus', 149, 785, 24, true, blue)
    text('LABORATORY  /  PATIENT REPORT', 81, 767, 9, true, gray)
    rect(419, 784, 141, 24, pale)
    text('SIMULATED REPORT', 434, 792, 10, true, blue)
    text(r.id, 420, 768, 10, true, navy, 139)
    rect(34, 758, 526, 1, pale)
    rect(34, 633, 526, 112, pale)
    if (photo) {
      page.drawImage(photo, { x: 47, y: 647, width: 84, height: 84 })
    } else {
      rect(47, 647, 84, 84, white)
      text('No photo', 69, 685, 10, true, gray)
    }
    field('Patient name', r.who, 147, 718, 221)
    field('Patient ID', r.patientId ?? 'Walk-in', 383, 718, 168)
    field('Date of birth', patient?.dob ?? 'Not supplied', 147, 669, 118)
    field('Sex', patient?.sex ?? 'Not supplied', 275, 669, 96)
    field('Origin', roles[r.org], 383, 669, 165)
    field('Reported', time, 35, 607, 237)
    field('Facility / source', r.facility || roles[r.org], 297, 607, 255)
    text(r.name, 35, 552, 17, true)
    text('No specimen collected', 441, 553, 10, false, gray, 119)
    rect(35, 511, 525, 27, navy)
    for (const [str, x] of [
      ['TEST', 48],
      ['RESULT', 245],
      ['UNIT', 343],
      ['SECTION', 424],
    ] as const)
      text(str, x, 521, 9, true, white)
    Object.entries(r.values).forEach(([key, v], idx) => {
      const i = +key,
        y = 491 - 26 * idx
      if (idx % 2 === 0) rect(35, y - 6, 525, 25, rgb(0.965, 0.977, 0.995))
      text(names[i], 48, y, 10.5, true)
      text(v, 245, y, 11, true, blue)
      text(units[i], 343, y)
      text(
        [0, 1, 2, 9].includes(i)
          ? 'Vital signs'
          : i === 4
            ? 'Haematology'
            : 'Biochemistry',
        424,
        y,
        10,
        false,
        gray,
      )
    })
    rect(35, 94, 525, 73, pale)
    rect(35, 94, 4, 73)
    text('For demonstration only', 50, 145, 11, true, blue)
    text(
      'All readings are simulated. No laboratory or clinician has verified these results.',
      50,
      127,
      10,
    )
    text(
      'Clinical reference intervals do not apply. Do not use this report for medical decisions.',
      50,
      111,
      10,
    )
    rect(35, 70, 525, 1, pale)
    text('HEMA NEXUS    /    PRIVATE COPY', 35, 48, 9, true, gray)
    text(
      'Page ' + (index + 1) + ' of ' + reports.length,
      480,
      48,
      9,
      false,
      gray,
      80,
    )
  }
  return doc.save()
}
