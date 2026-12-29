import { defineConfig } from 'vite'
import { randomBytes } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { BlobsServer } from '@netlify/blobs/server'
import { localDatabase } from './server/local.mjs'
import { handle } from './server/api.ts'

export default defineConfig({
  server: {
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/.local-data/**',
      ],
    },
  },
  plugins: [
    {
      name: 'local-demo-api',
      apply: 'serve',
      async configureServer(server) {
        const token = randomBytes(32).toString('hex')
        const blobs = new BlobsServer({
          directory: '.local-data',
          token,
          logger: () => {},
        })
        const { port } = await blobs.start()
        const store = getStore({
          name: 'demo',
          siteID: 'local',
          token,
          apiURL: 'http://127.0.0.1:' + port,
          consistency: 'strong',
        })
        const { db, sql } = await localDatabase('.local-data/postgres', store)
        server.httpServer?.on('close', () => {
          void sql.close()
          void blobs.stop()
        })
        server.middlewares.use(async (req, res, next) => {
          if (!req.url.startsWith('/api/')) return next()
          const chunks = []
          for await (const chunk of req) chunks.push(chunk)
          const response = await handle(
            new Request('http://' + req.headers.host + req.url, {
              method: req.method,
              headers: req.headers,
              body: chunks.length ? Buffer.concat(chunks) : undefined,
            }),
            db,
          )
          res.writeHead(response.status, Object.fromEntries(response.headers))
          res.end(Buffer.from(await response.arrayBuffer()))
        })
      },
    },
  ],
})
