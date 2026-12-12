import type { AnyTable, Attachment, Backend, Channel, Message, Production, Profile } from './types'
import { MAX_FILE_BYTES } from './util'

// Modo demo: sin Supabase configurado, todo vive en localStorage de este navegador.
// Sirve para probar el panel; no hay usuarios reales ni se comparte con nadie.
// Los archivos quedan en memoria y se pierden al recargar la página.

const KEY = 'panel-producciones-demo-v1'
const ME = 'demo-me'

interface Db {
  profiles: Profile[]
  productions: Production[]
  channels: Channel[]
  messages: Message[]
  attachments: Attachment[]
}

const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString()
const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)

function seed(): Db {
  const p = (id: string, full_name: string, role: Profile['role'] = 'member'): Profile => ({
    id,
    full_name,
    email: `${id}@demo.local`,
    role,
    active: true,
    joined: true,
    created_at: ago(9000),
  })
  const prod = (
    id: string,
    title: string,
    client: string,
    status: Production['status'],
    position: number,
    tools: string,
    assignee_id: string | null,
    due: number | null,
  ): Production => ({
    id,
    title,
    client,
    status,
    position,
    tools,
    assignee_id,
    due_date: due == null ? null : day(due),
    description: null,
    created_by: ME,
    created_at: ago(5000 - position),
  })
  return {
    profiles: [p(ME, 'Tú (demo)', 'admin'), p('demo-cami', 'Camila Rojas'), p('demo-nico', 'Nicolás Vera')],
    productions: [
      prod('d1', 'Spot de lanzamiento 30"', 'Cliente A', 'generacion', 1, 'Video IA · Imagen IA', 'demo-cami', 5),
      prod('d2', 'Reel para redes', 'Cliente B', 'revision', 1, 'Video IA', ME, 1),
      prod('d3', 'Serie documental · ep. 1', 'Interno', 'brief', 1, '', null, null),
      prod('d4', 'Campaña de servicio público', 'Cliente C', 'edicion', 1, 'Video IA · Escalado', 'demo-nico', -1),
      prod('d5', 'Videoclip animado', 'Cliente D', 'entregado', 1, 'Animación IA', 'demo-nico', -6),
    ],
    channels: [
      { id: 'c-general', name: 'general', created_at: ago(9000) },
      { id: 'c-modelos', name: 'modelos-y-prompts', created_at: ago(8000) },
    ],
    messages: [
      { id: 'm1', channel_id: 'c-general', production_id: null, author_id: 'demo-cami', body: 'Buenas, ya subí los keyframes del spot al Drive.', created_at: ago(190) },
      { id: 'm2', channel_id: 'c-general', production_id: null, author_id: 'demo-nico', body: 'Perfecto. La campaña pasa a edición hoy.', created_at: ago(175) },
      { id: 'm3', channel_id: null, production_id: 'd1', author_id: 'demo-cami', body: 'Primera tanda de tomas lista, faltan los planos del interior.', created_at: ago(120) },
    ],
    attachments: [
      { id: 'a1', kind: 'link', name: 'Carpeta de keyframes', url: 'https://drive.google.com/drive/folders/demo', storage_path: null, size_bytes: null, mime: null, production_id: 'd1', message_id: 'm3', created_by: 'demo-cami', created_at: ago(120) },
    ],
  }
}

export function createLocalBackend(): Backend {
  const blobs = new Map<string, string>()
  const subs = new Set<(t: AnyTable) => void>()

  function read(): Db {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) return JSON.parse(raw) as Db
    } catch {
      /* datos corruptos: se vuelve a sembrar */
    }
    const db = seed()
    localStorage.setItem(KEY, JSON.stringify(db))
    return db
  }

  // Los archivos subidos en una sesión anterior ya no tienen contenido: se descartan.
  {
    const db = read()
    const kept = db.attachments.filter((a) => a.kind === 'link')
    if (kept.length !== db.attachments.length) {
      localStorage.setItem(KEY, JSON.stringify({ ...db, attachments: kept }))
    }
  }

  function write(table: AnyTable, fn: (db: Db) => void) {
    const db = read()
    fn(db)
    localStorage.setItem(KEY, JSON.stringify(db))
    subs.forEach((cb) => cb(table))
  }

  const row = () => ({ id: crypto.randomUUID(), created_at: new Date().toISOString() })
  const inConv = (m: Message, conv: object) =>
    'channel_id' in conv ? m.channel_id === conv.channel_id : m.production_id === (conv as { production_id: string }).production_id

  return {
    demo: true,

    async currentUserId() {
      return ME
    },
    onAuthChange() {
      return () => {}
    },
    async signIn() {},
    async signOut() {},
    async needsSetup() {
      return false
    },
    async setupAdmin() {},
    async requestPasswordReset() {},
    async resetPassword() {
      throw new Error('No disponible en modo demo')
    },
    async changePassword() {
      throw new Error('No disponible en modo demo')
    },

    async fetchTable(table) {
      return read()[table] as never
    },
    subscribe(cb) {
      subs.add(cb)
      return () => void subs.delete(cb)
    },

    async setMemberActive(id, active) {
      write('profiles', (db) => {
        const p = db.profiles.find((x) => x.id === id)
        if (p) p.active = active
      })
    },

    async inviteMember(email, name) {
      const p: Profile = { ...row(), email, full_name: name, role: 'member', active: true, joined: false }
      write('profiles', (db) => db.profiles.push(p))
      return { emailed: false, link: `${location.origin}/#/clave?token=demo&invitacion=1`, mailEnabled: false }
    },
    async sendMemberAccess() {
      return { emailed: false, link: `${location.origin}/#/clave?token=demo`, mailEnabled: false }
    },
    async listApiKeys() {
      return []
    },
    async createApiKey() {
      throw new Error('No disponible en modo demo')
    },
    async revokeApiKey() {},

    async createProduction(input) {
      const p: Production = {
        client: null,
        description: null,
        tools: null,
        assignee_id: null,
        due_date: null,
        ...input,
        ...row(),
        created_by: ME,
      }
      write('productions', (db) => db.productions.push(p))
      return p
    },
    async updateProduction(id, patch) {
      write('productions', (db) => {
        const p = db.productions.find((x) => x.id === id)
        if (p) Object.assign(p, patch)
      })
    },
    async deleteProduction(id) {
      write('productions', (db) => {
        db.productions = db.productions.filter((x) => x.id !== id)
        db.messages = db.messages.filter((x) => x.production_id !== id)
        db.attachments = db.attachments.filter((x) => x.production_id !== id)
      })
      subs.forEach((cb) => cb('attachments'))
    },

    async createChannel(name) {
      if (read().channels.some((c) => c.name === name)) throw new Error('Ya existe un canal con ese nombre')
      const c: Channel = { ...row(), name }
      write('channels', (db) => db.channels.push(c))
      return c
    },

    async listMessages(conv) {
      return read().messages.filter((m) => inConv(m, conv))
    },
    async sendMessage(conv, body) {
      const m: Message = { channel_id: null, production_id: null, ...conv, ...row(), author_id: ME, body }
      write('messages', (db) => db.messages.push(m))
      return m
    },
    async deleteMessage(id) {
      write('messages', (db) => {
        db.messages = db.messages.filter((x) => x.id !== id)
        db.attachments = db.attachments.filter((x) => x.message_id !== id)
      })
      subs.forEach((cb) => cb('attachments'))
    },

    async addLink(url, name, target) {
      const a: Attachment = { ...row(), kind: 'link', name, url, storage_path: null, size_bytes: null, mime: null, ...target, created_by: ME }
      write('attachments', (db) => db.attachments.push(a))
    },
    async uploadFile(file, target) {
      if (file.size > MAX_FILE_BYTES) throw new Error(`"${file.name}" supera los 20 MB`)
      const a: Attachment = { ...row(), kind: 'file', name: file.name, url: null, storage_path: 'demo', size_bytes: file.size, mime: file.type || null, ...target, created_by: ME }
      blobs.set(a.id, URL.createObjectURL(file))
      write('attachments', (db) => db.attachments.push(a))
    },
    async deleteAttachment(att) {
      const u = blobs.get(att.id)
      if (u) URL.revokeObjectURL(u)
      blobs.delete(att.id)
      write('attachments', (db) => {
        db.attachments = db.attachments.filter((x) => x.id !== att.id)
      })
    },
    async fileUrl(att) {
      const u = blobs.get(att.id)
      if (!u) throw new Error('Archivo no disponible en modo demo')
      return u
    },
  }
}
