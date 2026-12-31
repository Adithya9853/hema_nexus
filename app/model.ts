export const roles = ['Patient', 'Hospital', 'Diagnostic centre']
export const names = [
  'Heart rate',
  'Blood pressure',
  'Blood oxygen',
  'Blood glucose',
  'Haemoglobin',
  'Total cholesterol',
  'Triglycerides',
  'Uric acid',
  'CRP',
  'Temperature',
  'Creatinine',
  'Urea',
]
// Keep stored test IDs stable for previously published reports.
export const activeTests = names.map((_, i) => i).filter((i) => i !== 6)
export const units = [
  'bpm',
  'mmHg',
  '%',
  'mg/dL',
  'g/dL',
  'mg/dL',
  'mg/dL',
  'mg/dL',
  'mg/L',
  '°C',
  'mg/dL',
  'mg/dL',
]
export const defaults = [
  '72',
  '118/76',
  '98',
  '96',
  '14.2',
  '162',
  '135',
  '5.6',
  '3.2',
  '36.8',
  '0.9',
  '28',
]
export type Report = {
  age?: number
  sex?: string | null
  opened?: number
  patientId?: string
  facility?: string
  id: string
  name: string
  at: number
  who: string
  org: number
  values: Record<number, string>
  demo: true
}
export type Visit = {
  age?: number
  sex?: string | null
  id: string
  patientId?: string
  who: string
  org: number
  at: number
  tests: number[]
  status: 'Waiting' | 'Ordered' | 'Review' | 'Published' | 'Rejected'
  values?: Record<number, string>
}
export type Person = {
  name: string
  patientId: string
  dob: string | null
  sex: string | null
  photo: string | null
}
export type User = { role: number; id: string; name: string; username: string }
export const facilityFields = {
  contact: 'Contact person',
  phone: 'Phone',
  email: 'Email',
  registration: 'Registration number',
  address: 'Address',
} as const
export type FacilityDetails = Partial<
  Record<keyof typeof facilityFields, string>
>
export type Data = {
  facilityDetails?: FacilityDetails
  person?: Person
  shared?: Report[]
  pin?: string
  pinUntil?: number
  name: string
  anchor: number
  token: string
  expires: number
  logs: { at: number; title: string; org: number }[]
  visits: Visit[]
  reports: Report[]
  read: number
  revision: number
  match?: string
  patientId?: string
  matchId?: string
  matchDetails?: { age?: number; sex?: string | null }
}
export const day = 86400000
export function seed(now: number): Data {
  const base = { who: 'Aarav Rao', org: 0, demo: true as const }
  return {
    name: base.who,
    anchor: now,
    token: '',
    expires: 0,
    read: 0,
    revision: 0,
    logs: [],
    visits: [],
    reports: [
      {
        ...base,
        id: 'HN-3812',
        at: now - 3600000,
        name: 'Haemoglobin test',
        values: { 4: '14.2' },
      },
      {
        ...base,
        id: 'HN-3809',
        at: now - 2 * day,
        name: 'Total cholesterol test',
        values: { 5: '162' },
      },
      {
        ...base,
        id: 'HN-3801',
        at: now - 5 * day,
        name: 'Kidney function',
        values: { 7: '5.6', 10: '0.9', 11: '28' },
      },
      {
        ...base,
        id: 'HN-3798',
        at: now - 8 * day,
        name: 'Health screening',
        values: { 8: '3.2', 9: '36.8' },
      },
    ],
  }
}
export function simulate(
  tests: number[],
  mixed = false,
): Record<number, string> {
  const examples = [
    '54',
    '132/86',
    '93',
    '110',
    '11',
    '218',
    '',
    '2.7',
    '7.2',
    '38.1',
    '1.5',
    '12',
  ]
  if (mixed) return Object.fromEntries(tests.map((i) => [i, examples[i]]))
  return Object.fromEntries(
    tests.map((i) => [
      i,
      i == 1
        ? '120/78'
        : String(
            +(+defaults[i] * (0.98 + Math.random() * 0.04)).toFixed(
              [4, 7, 8, 9, 10].includes(i) ? 1 : 0,
            ),
          ),
    ]),
  )
}
