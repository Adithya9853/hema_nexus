import { names, units } from './model.ts'
export type Demographics = { age?: number; sex?: string | null }
export function ageAt(dob: string | null | undefined, at: number) {
  if (!dob) return
  const date = new Date(at).toISOString().slice(0, 10)
  if (dob > date) return
  return (
    +date.slice(0, 4) - +dob.slice(0, 4) - Number(date.slice(5) < dob.slice(5))
  )
}
// Adult examples only. Sources, units and assumptions are documented in manual.html#limits.
export const groups = [
  { title: 'Haematology', ids: [4] },
  { title: 'Biochemistry', ids: [3, 5, 6, 7, 8, 10, 11] },
  { title: 'Vital signs', ids: [0, 1, 2, 9] },
]
export function sections(values: Record<number, string>) {
  return groups
    .map((g) => ({ ...g, ids: g.ids.filter((i) => values[i] != null) }))
    .filter((g) => g.ids.length)
}
export function reference(
  i: number,
  value: string,
  context: Demographics = {},
) {
  const { age, sex } = context
  const result = (limit: string, flag = 'Unrated') => ({
    name: names[i],
    unit: units[i],
    limit,
    flag,
  })
  if (age != null && age < 18) return result('Paediatric range needed')
  const n = Number(value)
  const check = (lo: number, hi: number, suffix = '') =>
    result(
      lo + '–' + hi + suffix,
      !value.trim() || !Number.isFinite(n)
        ? 'Unrated'
        : n < lo
          ? 'Low'
          : n > hi
            ? 'High'
            : 'In range',
    )
  const below = (hi: number) =>
    result(
      '< ' + hi,
      !value.trim() || !Number.isFinite(n)
        ? 'Unrated'
        : n >= hi
          ? 'High'
          : 'In range',
    )
  const paired = (m: number, M: number, f: number, F: number) =>
    sex === 'Male'
      ? check(m, M)
      : sex === 'Female'
        ? check(f, F)
        : result('M ' + m + '–' + M + ' / F ' + f + '–' + F)
  switch (i) {
    case 0:
      return check(60, 100, ' resting')
    case 1: {
      const [s, d] = value.split('/').map(Number)
      const low = s < 90 || d < 60,
        high = s > 120 || d > 80
      return result(
        '90–120 / 60–80',
        !/^\d+\/\d+$/.test(value)
          ? 'Unrated'
          : low && high
            ? 'High & low'
            : low
              ? 'Low'
              : high
                ? 'High'
                : 'In range',
      )
    }
    case 2:
      return check(95, 100)
    case 3:
      return check(70, 99, ' fasting')
    case 4:
      return paired(13.8, 17.2, 12.1, 15.1)
    case 5:
      return below(200)
    case 7:
      return paired(4, 8.6, 3, 7.1)
    case 8:
      return below(5)
    case 9:
      return check(36.5, 37.3)
    case 10:
      return paired(0.7, 1.3, 0.5, 0.95)
    case 11:
      return check(15, 46.8) // Urea (not BUN), 2.5–7.8 mmol/L × 6.006
    default:
      return result('No interval')
  }
}
export function noteFor(d: Demographics) {
  return d.age != null && d.age < 18
    ? 'Adult limits omitted for children. Paediatric ranges require clinical review.'
    : (d.age == null
        ? 'Age unknown. Adult examples only. '
        : 'Adult examples only. ') +
        'Glucose assumes fasting. Vitals assume rest. Limits vary by laboratory and patient.'
}
// Candidate principles only, not a record of a performed assay.
export const methods: Record<number, string> = {
  0: 'Optical pulse sensing (PPG)',
  1: 'Oscillometric arm cuff',
  2: 'Red / infrared oximetry',
  3: 'GDH-FAD amperometry',
  4: 'Dual-wavelength photometry',
  5: 'Strip reflectance photometry',
  7: 'Amperometric strip',
  8: 'Immunoturbidimetry',
  9: 'Contact temperature probe',
  10: 'Enzymatic amperometry',
  11: 'Urease / ion-selective electrode',
}
export function specimen(values: Record<number, string>) {
  const ids = Object.keys(values).map(Number)
  const blood = ids.some((i) => [3, 4, 5, 7, 8, 10, 11].includes(i))
  const vital = ids.some((i) => [0, 1, 2, 9].includes(i))
  return (
    [
      blood ? 'Finger-prick capillary whole blood' : '',
      vital ? 'Non-invasive vital signs' : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'Unspecified'
  )
}
