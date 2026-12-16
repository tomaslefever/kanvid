import type { AnyTable, Attachment, Backend, Channel, Doc, Entity, Line, Message, Opportunity, Production, Profile } from './types'
import { MAX_FILE_BYTES } from './util'

// Modo demo (VITE_BACKEND=demo): todo vive en localStorage de este navegador.
// Sirve para probar el panel; no hay usuarios reales ni se comparte con nadie.
// Los archivos quedan en memoria y se pierden al recargar la página.

const KEY = 'panel-producciones-demo-v2'
const ME = 'demo-me'

interface Db {
  profiles: Profile[]
  productions: Production[]
  channels: Channel[]
  messages: Message[]
  attachments: Attachment[]
  opportunities: Opportunity[]
  entities: Entity[]
  lines?: Line[]
  docs?: Doc[]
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
    open: true,
    member_ids: [],
    entity_ids: [`e-${client.slice(-1).toLowerCase()}`].filter((e) => ['e-a', 'e-b', 'e-c', 'e-d'].includes(e)),
    created_by: ME,
    created_at: ago(5000 - position),
  })
  const ent = (id: string, name: string, kind = 'Cliente'): Entity => ({ id, name, kind, created_at: ago(9000) })
  const op = (id: string, title: string, status: Opportunity['status'], amount: number | null, entity: string, contact: string): Opportunity => ({
    id,
    title,
    status,
    position: 1,
    amount,
    currency: 'CLP',
    contact,
    source: 'Referido',
    description: null,
    due_date: day(10),
    production_id: null,
    entity_ids: [entity],
    created_by: ME,
    created_at: ago(3000),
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
    entities: [ent('e-a', 'Cliente A'), ent('e-b', 'Cliente B'), ent('e-c', 'Cliente C'), ent('e-d', 'Cliente D'), ent('e-ag', 'Agencia Norte', 'Agencia')],
    opportunities: [
      op('o1', 'Campaña de verano', 'solicitud', null, 'e-a', 'María (marketing)'),
      op('o2', 'Tres reels mensuales', 'cotizacion', 2400000, 'e-b', 'Pedro (gerencia)'),
      op('o3', 'Video institucional', 'negociacion', 5800000, 'e-ag', 'Ana (cuentas)'),
    ],
    attachments: [
      { id: 'a1', kind: 'link', name: 'Carpeta de keyframes', url: 'https://drive.google.com/drive/folders/demo', storage_path: null, size_bytes: null, mime: null, production_id: 'd1', message_id: 'm3', created_by: 'demo-cami', created_at: ago(120) },
    ],
  }
}

/** Documentación de ejemplo de la demo. */
function demoDocs(): Doc[] {
  const doc = (id: string, slug: string, title: string, summary: string, body: string, position: number): Doc => ({
    id,
    slug,
    title,
    summary,
    body,
    position,
    updated_by: ME,
    updated_by_name: 'Tú (demo)',
    created_at: ago(9000),
    updated_at: ago(300),
  })
  return [
    doc('doc-1', 'metodo', 'Método de trabajo', 'Antes de empezar o retomar cualquier producción.', '## Etapas\n\n1. Brief\n2. Guion\n3. Storyboard con maqueta\n4. Producción\n5. Entrega\n\n> Las reglas de esta sección son obligatorias.', 1),
    doc('doc-2', 'modelos', 'Modelos de generación', 'Antes de generar imágenes o video.', '| Uso | Modelo |\n| --- | --- |\n| Imagen | Modelo A, 2K |\n| Video boceto | Modelo B, 720p |', 2),
  ]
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
    'channel_id' in conv
      ? m.channel_id === conv.channel_id
      : 'opportunity_id' in conv
        ? m.opportunity_id === conv.opportunity_id
        : m.production_id === (conv as { production_id: string }).production_id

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
      // Datos guardados por una versión anterior de la demo: completa lo que hoy se espera.
      if (table === 'lines')
        return (read().lines ?? []).map((l) => ({
          ...l,
          pieces: l.pieces.map((p) => ({ ...p, name: p.name ?? p.kind, versions: p.versions.map((v) => ({ ...v, comments: v.comments ?? [] })) })),
        })) as never
      // La demo guardada antes de la documentación arranca con el ejemplo.
      if (table === 'docs') return [...(read().docs ?? demoDocs())].sort((a, b) => a.position - b.position) as never
      return (read()[table] ?? []) as never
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
        open: false,
        member_ids: [],
        entity_ids: [],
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

    async createOpportunity(input) {
      const o: Opportunity = { amount: null, currency: 'CLP', contact: null, source: null, description: null, due_date: null, entity_ids: [], ...input, ...row(), production_id: null, created_by: ME }
      write('opportunities', (db) => db.opportunities.push(o))
      return o
    },
    async updateOpportunity(id, patch) {
      write('opportunities', (db) => {
        const o = db.opportunities.find((x) => x.id === id)
        if (o) Object.assign(o, patch)
      })
    },
    async deleteOpportunity(id) {
      write('opportunities', (db) => {
        db.opportunities = db.opportunities.filter((x) => x.id !== id)
        db.messages = db.messages.filter((x) => x.opportunity_id !== id)
        db.attachments = db.attachments.filter((x) => x.opportunity_id !== id)
      })
      subs.forEach((cb) => cb('attachments'))
    },
    async convertOpportunity(id, opts) {
      const o = read().opportunities.find((x) => x.id === id)
      if (!o) throw new Error('Esa oportunidad no existe')
      if (o.production_id) throw new Error('Esta oportunidad ya tiene una producción')
      const p: Production = { ...row(), title: o.title, client: null, description: o.description, tools: null, status: 'brief', position: Date.now(), assignee_id: opts.assignee_id, due_date: null, open: false, member_ids: opts.member_ids, entity_ids: [...o.entity_ids], created_by: ME }
      write('productions', (db) => db.productions.push(p))
      write('opportunities', (db) => {
        const x = db.opportunities.find((y) => y.id === id)
        if (x) Object.assign(x, { production_id: p.id, status: 'ganada' })
      })
      return p
    },

    async createEntity(name, kind) {
      const e: Entity = { ...row(), name, kind }
      write('entities', (db) => db.entities.push(e))
      return e
    },
    async updateEntity(id, patch) {
      write('entities', (db) => {
        const e = db.entities.find((x) => x.id === id)
        if (e) Object.assign(e, patch)
      })
    },
    async deleteEntity(id) {
      write('entities', (db) => {
        db.entities = db.entities.filter((x) => x.id !== id)
        for (const p of db.productions) p.entity_ids = p.entity_ids.filter((x) => x !== id)
        for (const o of db.opportunities) o.entity_ids = o.entity_ids.filter((x) => x !== id)
      })
      subs.forEach((cb) => cb('productions'))
      subs.forEach((cb) => cb('opportunities'))
    },

    async createDoc(input) {
      const db = read()
      const docs = db.docs ?? demoDocs()
      if (docs.some((d) => d.slug === input.slug)) throw new Error('Ya hay un documento con ese identificador')
      const now = new Date().toISOString()
      const d: Doc = {
        ...row(),
        summary: null,
        body: '',
        ...input,
        position: Math.max(0, ...docs.map((x) => x.position)) + 1,
        updated_by: ME,
        updated_by_name: db.profiles.find((p) => p.id === ME)?.full_name ?? null,
        updated_at: now,
      }
      write('docs', (x) => (x.docs = [...docs, d]))
      return d
    },
    async updateDoc(id, patch) {
      write('docs', (db) => {
        db.docs = (db.docs ?? demoDocs()).map((d) => (d.id === id ? { ...d, ...patch, updated_at: new Date().toISOString() } : d))
      })
    },
    async deleteDoc(id) {
      write('docs', (db) => {
        db.docs = (db.docs ?? demoDocs()).filter((d) => d.id !== id)
      })
    },

    async createChannel(name) {
      if (read().channels.some((c) => c.name === name)) throw new Error('Ya existe un canal con ese nombre')
      const c: Channel = { ...row(), name }
      write('channels', (db) => db.channels.push(c))
      return c
    },
    async renameChannel(id, name) {
      if (read().channels.some((c) => c.name === name && c.id !== id)) throw new Error('Ya existe un canal con ese nombre')
      write('channels', (db) => {
        const c = db.channels.find((x) => x.id === id)
        if (c) c.name = name
      })
    },
    async deleteChannel(id) {
      write('channels', (db) => {
        const gone = new Set(db.messages.filter((m) => m.channel_id === id).map((m) => m.id))
        db.channels = db.channels.filter((c) => c.id !== id)
        db.messages = db.messages.filter((m) => !gone.has(m.id))
        db.attachments = db.attachments.filter((a) => !a.message_id || !gone.has(a.message_id))
      })
      subs.forEach((cb) => cb('attachments'))
    },

    async createLine(production_id, name) {
      const l: Line = { ...row(), production_id, name, position: Date.now(), discarded: false, created_by: ME, pieces: [] }
      write('lines', (db) => (db.lines ??= []).push(l))
      return l
    },
    async updateLine(id, patch) {
      write('lines', (db) => Object.assign(db.lines?.find((l) => l.id === id) ?? {}, patch))
    },
    async deleteLine(id) {
      write('lines', (db) => (db.lines = db.lines?.filter((l) => l.id !== id)))
    },
    async createPiece(line_id, input) {
      write('lines', (db) => {
        const l = db.lines?.find((x) => x.id === line_id)
        if (!l) return
        if (l.pieces.some((x) => x.name.toLowerCase() === input.name.toLowerCase())) throw new Error('Esa línea ya tiene una pieza con ese nombre')
        const p = { id: crypto.randomUUID(), line_id, name: input.name, kind: input.kind, position: Date.now(), status: input.attachment_id ? 'revision' : 'borrador', client_note: null, updated_at: ago(0), versions: [] } as Line['pieces'][number]
        if (input.attachment_id) p.versions.push({ ...row(), piece_id: p.id, number: 1, attachment_id: input.attachment_id, note: input.note ?? null, created_by: ME, votes: [], comments: [], review: null })
        l.pieces.push(p)
      })
    },
    async addVersion(piece_id, input) {
      write('lines', (db) => {
        const p = (db.lines ?? []).flatMap((l) => l.pieces).find((x) => x.id === piece_id)
        if (!p) return
        if (p.status !== 'descartada') p.status = 'revision'
        p.versions.push({ ...row(), piece_id: p.id, number: (p.versions.at(-1)?.number ?? 0) + 1, attachment_id: input.attachment_id, note: input.note, created_by: ME, votes: [], comments: [], review: null })
      })
    },
    async deletePiece(id) {
      write('lines', (db) => {
        for (const l of db.lines ?? []) l.pieces = l.pieces.filter((p) => p.id !== id)
      })
    },
    async deleteVersion(id) {
      write('lines', (db) => {
        for (const l of db.lines ?? []) for (const p of l.pieces) p.versions = p.versions.filter((v) => v.id !== id)
      })
    },
    async vote(version_id, value, comment) {
      write('lines', (db) => {
        const v = (db.lines ?? []).flatMap((l) => l.pieces).flatMap((p) => p.versions).find((x) => x.id === version_id)
        if (!v) return
        v.votes = v.votes.filter((x) => x.user_id !== ME)
        if (value) v.votes.push({ version_id, user_id: ME, value, comment, created_at: ago(0) })
      })
    },
    async updatePiece(id, patch) {
      write('lines', (db) => {
        const from = (db.lines ?? []).find((l) => l.pieces.some((p) => p.id === id))
        const p = from?.pieces.find((x) => x.id === id)
        if (!from || !p) return
        Object.assign(p, patch)
        const to = patch.line_id && db.lines?.find((l) => l.id === patch.line_id)
        if (to && to !== from) {
          from.pieces = from.pieces.filter((x) => x.id !== id)
          to.pieces.push(p)
        }
      })
    },
    async createReviewPackage() {
      throw new Error('Los links para el cliente no existen en el modo demo')
    },
    async listReviewLinks() {
      return []
    },
    async shareVersion() {
      throw new Error('Los links para el cliente no existen en el modo demo')
    },
    async shareAttachment() {
      throw new Error('Los links para el cliente no existen en el modo demo')
    },
    async addComment(version_id, body, time_seconds) {
      write('lines', (db) => {
        const v = (db.lines ?? []).flatMap((l) => l.pieces).flatMap((p) => p.versions).find((x) => x.id === version_id)
        if (v) (v.comments ??= []).push({ ...row(), version_id, author_id: ME, client_name: null, time_seconds, body, resolved: false })
      })
    },
    async resolveComment(id, resolved) {
      write('lines', (db) => {
        for (const v of (db.lines ?? []).flatMap((l) => l.pieces).flatMap((p) => p.versions)) for (const c of v.comments ?? []) if (c.id === id) c.resolved = resolved
      })
    },
    async deleteComment(id) {
      write('lines', (db) => {
        for (const v of (db.lines ?? []).flatMap((l) => l.pieces).flatMap((p) => p.versions)) v.comments = (v.comments ?? []).filter((c) => c.id !== id)
      })
    },
    async createReviewLink() {
      throw new Error('Los links para el cliente no existen en el modo demo')
    },
    async revokeReviewLink() {},

    async latestMessage() {
      return null // en la demo solo escribe quien la usa
    },
    async messageActivity() {
      const out = new Map<string, { key: string; at: string | null; last: string }>()
      for (const m of read().messages) {
        if (m.opportunity_id) continue
        const key = m.production_id ? `p:${m.production_id}` : `c:${m.channel_id}`
        const r = out.get(key) ?? { key, at: null, last: '' }
        if (r.last < m.created_at) r.last = m.created_at
        if (m.author_id !== ME && (r.at ?? '') < m.created_at) r.at = m.created_at
        out.set(key, r)
      }
      return [...out.values()]
    },
    async listMessages(conv) {
      return read().messages.filter((m) => inConv(m, conv))
    },
    async sendMessage(conv, body) {
      const m: Message = { channel_id: null, production_id: null, opportunity_id: null, ...conv, ...row(), author_id: ME, body }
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
