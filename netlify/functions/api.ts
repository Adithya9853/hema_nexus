import { getStore } from '@netlify/blobs'
import { getDatabase } from '@netlify/database'
import { handle } from '../../server/api.ts'
import { inTransaction } from '../../server/database.ts'

let database: ReturnType<typeof getDatabase> | undefined
export default async function api(request: Request) {
  return handle(request, {
    legacy: getStore({ name: 'hema-demo-v1', consistency: 'strong' }),
    async transaction(run) {
      database ??= getDatabase()
      const client = await database.pool.connect()
      try {
        return await inTransaction(client, run)
      } finally {
        client.release()
      }
    },
  })
}
export const config = {
  path: ['/api/workspace', '/api/report', '/api/results.csv'],
}
