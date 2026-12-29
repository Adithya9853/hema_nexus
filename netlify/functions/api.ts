import { getStore } from '@netlify/blobs'
import { getDatabase } from '@netlify/database'
import { handle } from '../../server/api.ts'
import { destination, drainDirectory } from '../../server/directory.ts'
import { inTransaction } from '../../server/database.ts'

let database: ReturnType<typeof getDatabase> | undefined
type Context = {
  deploy?: { context?: string }
  waitUntil: (promise: Promise<unknown>) => void
}
export default async function api(request: Request, context?: Context) {
  const response = await handle(request, {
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
  const to = destination(process.env, context?.deploy?.context)
  if (response.ok && request.method === 'POST' && database && context && to) {
    context.waitUntil(
      drainDirectory(database.pool, to).catch(() => {
        console.warn(
          'Directory delivery is pending. The next request will retry.',
        )
      }),
    )
  }
  return response
}
export const config = {
  path: ['/api/workspace', '/api/report', '/api/results.csv'],
}
