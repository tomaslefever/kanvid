import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type pg from 'pg'
import { sendLinkMail } from './mail.ts'

// Autenticación con Better Auth (librería autoalojada: todo vive en este
// servidor y en Postgres, sin servicios externos).
//
// - No hay registro público: las cuentas se crean por invitación de un admin.
// - Invitar = crear el usuario sin clave + un token de "definir clave" de 7 días.
//   El invitado define su clave con el mismo flujo que una recuperación.

/** Header interno con la IP del visitante; lo que mande el cliente se descarta. */
export const CLIENT_IP_HEADER = 'x-panel-client-ip'

export const INVITE_DAYS = 7
const RESET_HOURS = 1

// Formato propio de hash (scrypt), el mismo de las cuentas anteriores a Better Auth.
function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return new Promise((resolve, reject) =>
    scrypt(password, salt, 64, (err, key) =>
      err ? reject(err) : resolve(`scrypt$${salt.toString('base64')}$${key.toString('base64')}`),
    ),
  )
}

function verifyPassword({ hash, password }: { hash: string; password: string }): Promise<boolean> {
  const [, salt, stored] = hash.split('$')
  const expected = Buffer.from(stored ?? '', 'base64')
  return new Promise((resolve) =>
    scrypt(password, Buffer.from(salt ?? '', 'base64'), 64, (err, key) =>
      resolve(!err && expected.length > 0 && key.length === expected.length && timingSafeEqual(key, expected)),
    ),
  )
}

/** AUTH_SECRET del entorno o, si falta, uno generado y guardado en la carpeta de datos. */
async function loadSecret(dataDir: string): Promise<string> {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET
  const file = path.join(dataDir, 'auth-secret')
  if (existsSync(file)) return (await readFile(file, 'utf8')).trim()
  const secret = randomBytes(32).toString('base64url')
  await writeFile(file, secret, { mode: 0o600 })
  console.log(`Secreto de sesión generado en ${file}`)
  return secret
}

/** Origen público del panel: APP_URL o, si falta, el del navegador que hizo la petición. */
export function publicOrigin(request?: Request): string {
  const fixed = process.env.APP_URL?.replace(/\/+$/, '')
  if (fixed) return fixed
  const origin = request?.headers.get('origin')
  if (origin) return origin
  return request ? new URL(request.url).origin : 'http://localhost:8787'
}

export const passwordLink = (origin: string, token: string, invite: boolean) =>
  `${origin}/#/clave?token=${token}${invite ? '&invitacion=1' : ''}`

export async function createAuth(pool: pg.Pool, dataDir: string) {
  const appUrl = process.env.APP_URL?.replace(/\/+$/, '')

  const auth = betterAuth({
    database: pool,
    secret: await loadSecret(dataDir),
    baseURL: appUrl || undefined,
    basePath: '/api/auth',
    // En desarrollo el navegador entra por Vite (otro puerto que la API).
    trustedOrigins: process.env.NODE_ENV === 'production' ? [] : ['http://localhost:*', 'http://127.0.0.1:*'],

    user: {
      modelName: 'users',
      fields: { name: 'full_name', emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' },
      additionalFields: {
        role: { type: 'string', required: false, defaultValue: 'member', input: false },
        active: { type: 'boolean', required: false, defaultValue: false, input: false },
      },
    },
    session: { modelName: 'auth_session', expiresIn: 30 * 86400, updateAge: 86400 },
    account: { modelName: 'auth_account' },
    verification: { modelName: 'auth_verification' },

    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 8,
      maxPasswordLength: 200,
      password: { hash: hashPassword, verify: verifyPassword },
      resetPasswordTokenExpiresIn: RESET_HOURS * 3600,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, token }, request) {
        if ((user as { active?: boolean }).active === false) return
        await sendLinkMail({
          to: user.email,
          name: user.name,
          subject: 'Recupera tu clave del panel',
          intro: 'Recibimos una solicitud para cambiar tu clave del panel de producciones.',
          button: 'Crear una clave nueva',
          link: passwordLink(publicOrigin(request), token, false),
          expires: `${RESET_HOURS} hora`,
        })
      },
      // Quien define su clave desde un link recibido por correo demostró que el correo es suyo.
      async onPasswordReset({ user }) {
        await pool.query('update users set email_verified = true where id = $1 and not email_verified', [user.id])
      },
    },

    advanced: {
      database: { generateId: 'uuid' },
      cookiePrefix: 'panel',
      useSecureCookies: process.env.COOKIE_SECURE === '1',
      // La IP la calcula el servidor (clientIp en index.ts) y llega en este header.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    rateLimit: { enabled: true },
  })

  // Crea o actualiza las tablas propias de Better Auth (sesiones, credenciales, tokens).
  const { runMigrations } = await getMigrations(auth.options)
  await runMigrations()

  return auth
}

export type Auth = Awaited<ReturnType<typeof createAuth>>
