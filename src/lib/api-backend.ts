import { createAuthClient } from 'better-auth/client'
import type { AccessLink, AnyTable, ApiKey, Backend, Conv } from './types'
import { MAX_FILE_BYTES } from './util'

// Backend propio: servidor Node (carpeta server/) sobre Postgres.
// El tiempo real llega por SSE: triggers de Postgres → NOTIFY → /api/events.

// Sesión y claves: cliente de Better Auth contra /api/auth del mismo servidor.
const auth = createAuthClient({
  baseURL: window.location.origin,
  fetchOptions: { headers: { 'X-Requested-With': 'panel' } },
})

const AUTH_ERRORS: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Correo o clave incorrectos',
  INVALID_PASSWORD: 'La clave actual no es correcta',
  PASSWORD_TOO_SHORT: 'La clave debe tener al menos 8 caracteres',
  PASSWORD_TOO_LONG: 'La clave es demasiado larga',
  INVALID_TOKEN: 'El link ya se usó o venció. Pide uno nuevo.',
  USER_NOT_FOUND: 'Esa cuenta ya no existe',
  INVALID_EMAIL: 'Correo inválido',
}

/** Lanza un error en español si la llamada de Better Auth falló. */
function authOk<T>(r: { data: T | null; error: { code?: string; message?: string; status: number } | null }): T {
  if (!r.error) return r.data as T
  if (r.error.status === 429) throw new Error('Demasiados intentos. Espera un momento y vuelve a probar.')
  throw new Error(AUTH_ERRORS[r.error.code ?? ''] ?? r.error.message ?? 'No se pudo completar la operación')
}

const ALL: AnyTable[] = ['profiles', 'productions', 'channels', 'attachments', 'messages', 'opportunities', 'entities', 'lines', 'docs']

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'panel',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('No se pudo conectar con el servidor del panel')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error ?? `Error ${res.status}`)
  return data as T
}

const qs = (params: Record<string, string | null>) =>
  new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] != null)).toString()

export function createApiBackend(): Backend {
  const authSubs = new Set<() => void>()
  const subs = new Set<(t: AnyTable) => void>()
  let source: EventSource | null = null
  let dropped = false

  // Una sola conexión SSE compartida mientras haya alguien suscrito.
  function ensureSource() {
    if (source || subs.size === 0) return
    source = new EventSource('/api/events')
    source.onmessage = (e) => subs.forEach((cb) => cb(e.data as AnyTable))
    source.onerror = () => {
      dropped = true
    }
    source.addEventListener('ready', () => {
      // Tras una reconexión pudieron perderse avisos: se relee todo.
      if (dropped) ALL.forEach((t) => subs.forEach((cb) => cb(t)))
      dropped = false
    })
  }
  function closeSource() {
    source?.close()
    source = null
    dropped = false
  }
  const authChanged = () => {
    closeSource()
    authSubs.forEach((cb) => cb())
  }

  return {
    demo: false,

    async currentUserId() {
      return authOk(await auth.getSession())?.user.id ?? null
    },
    onAuthChange(cb) {
      authSubs.add(cb)
      return () => void authSubs.delete(cb)
    },
    async signIn(email, password) {
      authOk(await auth.signIn.email({ email, password }))
      authChanged()
    },
    async signOut() {
      authOk(await auth.signOut())
      authChanged()
    },
    async needsSetup() {
      return (await api<{ needsSetup: boolean }>('GET', '/setup')).needsSetup
    },
    async setupAdmin(email, password, name) {
      await api('POST', '/setup', { email, password, name })
      authOk(await auth.signIn.email({ email, password }))
      authChanged()
    },
    async requestPasswordReset(email) {
      authOk(await auth.requestPasswordReset({ email }))
    },
    async resetPassword(token, password) {
      authOk(await auth.resetPassword({ token, newPassword: password }))
    },
    async changePassword(current, next) {
      authOk(await auth.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true }))
    },

    fetchTable: (table) => api('GET', `/tables/${table}`),
    subscribe(cb) {
      subs.add(cb)
      ensureSource()
      return () => {
        subs.delete(cb)
        if (subs.size === 0) closeSource()
      }
    },

    async setMemberActive(id, active) {
      await api('POST', `/members/${id}/active`, { active })
    },

    inviteMember: (email, name) => api<AccessLink>('POST', '/members/invite', { email, name }),
    sendMemberAccess: (id) => api<AccessLink>('POST', `/members/${id}/access`, {}),

    listApiKeys: () => api<ApiKey[]>('GET', '/keys'),
    createApiKey: (name) => api<ApiKey>('POST', '/keys', { name }),
    async revokeApiKey(id) {
      await api('DELETE', `/keys/${id}`)
    },

    createProduction: (input) => api('POST', '/productions', input),
    async updateProduction(id, patch) {
      await api('PATCH', `/productions/${id}`, patch)
    },
    async deleteProduction(id) {
      await api('DELETE', `/productions/${id}`)
    },

    createOpportunity: (input) => api('POST', '/opportunities', input),
    async updateOpportunity(id, patch) {
      await api('PATCH', `/opportunities/${id}`, patch)
    },
    async deleteOpportunity(id) {
      await api('DELETE', `/opportunities/${id}`)
    },
    convertOpportunity: (id, opts) => api('POST', `/opportunities/${id}/convert`, opts),

    createEntity: (name, kind) => api('POST', '/entities', { name, kind }),
    async updateEntity(id, patch) {
      await api('PATCH', `/entities/${id}`, patch)
    },
    async deleteEntity(id) {
      await api('DELETE', `/entities/${id}`)
    },

    createDoc: (input) => api('POST', '/docs', input),
    async updateDoc(id, patch) {
      await api('PATCH', `/docs/${id}`, patch)
    },
    async deleteDoc(id) {
      await api('DELETE', `/docs/${id}`)
    },

    createChannel: (name) => api('POST', '/channels', { name }),
    async renameChannel(id, name) {
      await api('PATCH', `/channels/${id}`, { name })
    },
    async deleteChannel(id) {
      await api('DELETE', `/channels/${id}`)
    },

    createLine: (production_id, name) => api('POST', '/lines', { production_id, name }),
    async updateLine(id, patch) {
      await api('PATCH', `/lines/${id}`, patch)
    },
    async deleteLine(id) {
      await api('DELETE', `/lines/${id}`)
    },
    async createPiece(line_id, input) {
      await api('POST', `/lines/${line_id}/pieces`, input)
    },
    async addVersion(piece_id, input) {
      await api('POST', `/pieces/${piece_id}/versions`, input)
    },
    async deletePiece(id) {
      await api('DELETE', `/pieces/${id}`)
    },
    async deleteVersion(id) {
      await api('DELETE', `/versions/${id}`)
    },
    async vote(version_id, value, comment) {
      if (value) await api('PUT', `/versions/${version_id}/vote`, { value, comment })
      else await api('DELETE', `/versions/${version_id}/vote`)
    },
    async updatePiece(id, patch) {
      await api('PATCH', `/pieces/${id}`, patch)
    },
    createReviewLink: (version_id) => api('POST', `/versions/${version_id}/review-link`),
    createReviewPackage: (production_id, version_ids, attachment_ids) => api('POST', '/review-links', { production_id, version_ids, attachment_ids }),
    listReviewLinks: (production_id) => api('GET', `/productions/${production_id}/review-links`),
    shareVersion: (version_id) => api('POST', `/versions/${version_id}/share`),
    shareAttachment: (attachment_id) => api('POST', `/attachments/${attachment_id}/share`),
    async addComment(version_id, body, time_seconds) {
      await api('POST', `/versions/${version_id}/comments`, { body, time_seconds })
    },
    async resolveComment(id, resolved) {
      await api('PATCH', `/comments/${id}`, { resolved })
    },
    async deleteComment(id) {
      await api('DELETE', `/comments/${id}`)
    },
    async revokeReviewLink(id) {
      await api('DELETE', `/review-links/${id}`)
    },

    latestMessage: () => api('GET', '/messages/latest'),
    messageActivity: () => api('GET', '/messages/activity'),
    listMessages: (conv: Conv) => api('GET', `/messages?${qs(conv as Record<string, string>)}`),
    sendMessage: (conv, body) => api('POST', '/messages', { ...conv, body }),
    async deleteMessage(id) {
      await api('DELETE', `/messages/${id}`)
    },

    async addLink(url, name, target) {
      await api('POST', '/attachments/link', { url, name, ...target })
    },
    async uploadFile(file, target) {
      if (file.size > MAX_FILE_BYTES) throw new Error(`"${file.name}" supera los 20 MB`)
      const res = await fetch(`/api/attachments/file?${qs({ name: file.name, production_id: target.production_id, message_id: target.message_id, opportunity_id: target.opportunity_id ?? null })}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'panel', 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      }).catch(() => {
        throw new Error(`No se pudo subir "${file.name}"`)
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Error ${res.status}`)
    },
    async deleteAttachment(att) {
      await api('DELETE', `/attachments/${att.id}`)
    },
    async fileUrl(att) {
      return `/api/attachments/${att.id}/file`
    },
  }
}
