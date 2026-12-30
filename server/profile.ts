import jpeg from 'jpeg-js'
import type { Queryable } from './database.ts'
import { answer, fail, type Account } from './auth.ts'

export async function profile(sql: Queryable, uid: string) {
  const row = (
    await sql.query(
      'SELECT patient_id,display_name,dob::text AS dob,sex,portrait FROM hn_accounts WHERE account_id=$1 AND role=0',
      [uid],
    )
  ).rows[0]
  return row ? portraitProfile(row) : undefined
}
export function portraitProfile(row: Record<string, any>) {
  return {
    patientId: row.patient_id,
    name: row.display_name,
    dob: row.dob,
    sex: row.sex,
    photo: row.portrait
      ? 'data:image/jpeg;base64,' + Buffer.from(row.portrait).toString('base64')
      : null,
  }
}
export async function photo(sql: Queryable, a: Account, b: any) {
  if (a.role !== 0) return fail('Patient account required.', 403)
  let image: Buffer | null = null
  if (b.photo !== null) {
    if (
      typeof b.photo !== 'string' ||
      !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(b.photo) ||
      b.photo.length > 450000
    )
      return fail('Select a smaller JPEG.')
    try {
      const frame = jpeg.decode(Buffer.from(b.photo.split(',')[1], 'base64'), {
        maxMemoryUsageInMB: 24,
        maxResolutionInMP: 0.3,
        tolerantDecoding: false,
      })
      if (frame.width !== 448 || frame.height !== 448)
        return fail('Invalid image size.')
      image = jpeg.encode(frame, 88).data
    } catch {
      return fail('Unreadable photo.')
    }
  }
  await sql.query('UPDATE hn_accounts SET portrait=$2 WHERE account_id=$1', [
    a.account_id,
    image,
  ])
  return answer({
    photo: image ? 'data:image/jpeg;base64,' + image.toString('base64') : null,
  })
}
