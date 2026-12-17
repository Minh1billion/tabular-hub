import crypto from 'node:crypto'

const b64url = (value: Buffer | string) => Buffer.from(value).toString('base64url')

/**
 * Sign a session token the same way the API does (HS256 with a unique `jti`). Used by tests that must not
 * reuse the shared token, such as logout, which revokes the token it was given.
 */
export function signSessionToken(userId: string, secret: string) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = b64url(
    JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600, jti: crypto.randomBytes(16).toString('hex') }),
  )
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url')
  return `${header}.${payload}.${signature}`
}
