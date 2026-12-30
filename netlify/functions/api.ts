import { getDatabase } from '@netlify/database'
import { handle } from '../../server/api.ts'
import { destination, drainDirectory } from '../../server/directory.ts'
import { inTransaction } from '../../server/database.ts'

let database: ReturnType<typeof getDatabase> | undefined
type Context = {
  ip?: string
  deploy?: { context?: string }
  waitUntil: (promise: Promise<unknown>) => void
}
export default async function api(request: Request, context?: Context) {
  const response = await handle(
    request,
    {
      async transaction(run) {
        database ??= getDatabase()
        const client = await database.pool.connect()
        try {
          return await inTransaction(client, run)
        } finally {
          client.release()
        }
      },
    },
    { ip: context?.ip, owner: process.env.HN_OWNER_ID },
  )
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
  path: [
    '/api/workspace',
    '/api/report',
    '/api/results.csv',
    '/api/auth',
    '/api/photo',
    '/api/admin',
  ],
}
