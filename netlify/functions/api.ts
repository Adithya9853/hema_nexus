import { getStore } from '@netlify/blobs'
import { handle } from '../../server/api.ts'

export default async function api(request: Request) {
  return handle(
    request,
    getStore({ name: 'hema-demo-v1', consistency: 'strong' }),
  )
}
export const config = { path: ['/api/workspace', '/api/report'] }
