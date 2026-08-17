import cors from '@fastify/cors'
import Fastify from 'fastify'
import { existsSync } from 'node:fs'
import { AtemService } from './atem-service.js'
import { LocalAuth } from './auth.js'
import { PresetStore } from './preset-store.js'

if (existsSync('.env')) process.loadEnvFile('.env')
const server = Fastify({ logger: true })
const atem = new AtemService()
const auth = new LocalAuth()
const presets = new PresetStore(process.env.DATA_DIR)
await presets.initialize()

await server.register(cors, { origin: 'http://localhost:5173', credentials: true })

server.addHook('onRequest', async (request, reply) => {
  if (request.method === 'OPTIONS' || request.url.startsWith('/api/auth/')) return
  if (!auth.session(request)) return reply.code(401).send({ error: 'Authentication required' })
})

server.get('/api/auth/status', async (request) => {
  const session = auth.session(request)
  return { authenticated: Boolean(session), username: session?.username }
})

server.post<{ Body: { username?: string; password?: string } }>('/api/auth/login', async (request, reply) => {
  const token = auth.login(request.body?.username ?? '', request.body?.password ?? '')
  if (!token) return reply.code(401).send({ error: 'Invalid username or password' })
  return reply.header('set-cookie', auth.sessionCookie(token)).send({ authenticated: true, username: auth.username })
})

server.post('/api/auth/logout', async (request, reply) => {
  auth.logout(request)
  return reply.header('set-cookie', auth.clearCookie()).send({ authenticated: false })
})

server.get('/api/capabilities', async () => atem.status())

server.post<{ Body: { host: string; port?: number } }>('/api/connect', async (request, reply) => {
  const host = request.body?.host?.trim()
  if (!host) return reply.code(400).send({ error: 'ATEM IP address is required' })

  try {
    return await atem.connect(host, request.body.port)
  } catch (error) {
    return reply.code(502).send({
      error: error instanceof Error ? error.message : 'Could not connect to ATEM',
    })
  }
})

server.post('/api/disconnect', async () => {
  await atem.disconnect()
  return { connected: false }
})

server.post<{ Body: { outputId?: string; sourceId?: string } }>('/api/routes', async (request, reply) => {
  const { outputId, sourceId } = request.body ?? {}
  if (!outputId || !sourceId) return reply.code(400).send({ error: 'outputId and sourceId are required' })

  try {
    return await atem.route(outputId, sourceId)
  } catch (error) {
    return reply.code(409).send({ error: error instanceof Error ? error.message : 'Routing command failed' })
  }
})

server.post<{ Body: { routes?: Record<string, string> } }>('/api/routes/apply', async (request, reply) => {
  const routes = request.body?.routes
  if (!routes || Object.keys(routes).length === 0) return reply.code(400).send({ error: 'A routing preset is required' })

  try {
    return await atem.applyRoutes(routes)
  } catch (error) {
    return reply.code(409).send({ error: error instanceof Error ? error.message : 'Preset application failed' })
  }
})

server.get<{ Querystring: { host?: string } }>('/api/presets', async (request, reply) => {
  const host = request.query.host?.trim()
  if (!host) return reply.code(400).send({ error: 'host is required' })
  return presets.list(host)
})

server.post<{ Body: { host?: string; preset?: { id: string; name: string; routes: Record<string, string> } } }>('/api/presets', async (request, reply) => {
  const host = request.body?.host?.trim()
  const preset = request.body?.preset
  if (!host || !preset?.id || !preset.name || !preset.routes) return reply.code(400).send({ error: 'host and preset are required' })
  return presets.save(host, preset)
})

server.delete<{ Params: { presetId: string }; Querystring: { host?: string } }>('/api/presets/:presetId', async (request, reply) => {
  const host = request.query.host?.trim()
  if (!host) return reply.code(400).send({ error: 'host is required' })
  return presets.remove(host, request.params.presetId)
})

await server.listen({ port: 3001, host: '0.0.0.0' })
