import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { FastifyRequest } from 'fastify'

type Session = { username: string; expiresAt: number }

const sessionLifetimeMs = 12 * 60 * 60 * 1000

function readCookie(request: FastifyRequest, name: string) {
  const cookie = request.headers.cookie ?? ''
  return cookie.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${name}=`))?.slice(name.length + 1)
}

export class LocalAuth {
  readonly username: string
  private readonly passwordHash: Buffer
  private readonly salt = randomBytes(16)
  private readonly sessions = new Map<string, Session>()
  private readonly sessionSecret: string

  constructor() {
    this.username = process.env.ADMIN_USERNAME?.trim() ?? ''
    const password = process.env.ADMIN_PASSWORD ?? ''
    this.sessionSecret = process.env.SESSION_SECRET ?? ''
    if (!this.username || !password || !this.sessionSecret) {
      throw new Error('Authentication is not configured. Create backend/.env from .env.example and set secure values.')
    }
    this.passwordHash = scryptSync(password, this.salt, 64)
  }

  login(username: string, password: string) {
    const candidate = scryptSync(password, this.salt, 64)
    const valid = username === this.username && timingSafeEqual(candidate, this.passwordHash)
    if (!valid) return undefined

    const token = randomBytes(32).toString('base64url')
    this.sessions.set(token, { username: this.username, expiresAt: Date.now() + sessionLifetimeMs })
    return token
  }

  session(request: FastifyRequest) {
    const token = this.readSignedSession(request)
    if (!token) return undefined
    const session = this.sessions.get(token)
    if (!session || session.expiresAt < Date.now()) {
      if (token) this.sessions.delete(token)
      return undefined
    }
    return session
  }

  logout(request: FastifyRequest) {
    const token = this.readSignedSession(request)
    if (token) this.sessions.delete(token)
  }

  sessionCookie(token: string) {
    return `bm_audio_session=${token}.${this.signature(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${sessionLifetimeMs / 1000}`
  }

  clearCookie() {
    return 'bm_audio_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'
  }

  private signature(token: string) {
    return createHmac('sha256', this.sessionSecret).update(token).digest('base64url')
  }

  private readSignedSession(request: FastifyRequest) {
    const value = readCookie(request, 'bm_audio_session')
    if (!value) return undefined
    const separator = value.lastIndexOf('.')
    if (separator < 1) return undefined
    const token = value.slice(0, separator)
    const signature = value.slice(separator + 1)
    const expected = this.signature(token)
    if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return undefined
    return token
  }
}
