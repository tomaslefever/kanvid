export type Status = 'brief' | 'generacion' | 'edicion' | 'revision' | 'entregado'

export interface Profile {
  id: string
  full_name: string
  email: string
  role: 'admin' | 'member'
  active: boolean
  /** Ya definió su clave (aceptó la invitación). */
  joined: boolean
  created_at: string
}

/** Resultado de invitar o reenviar acceso: si no salió correo, trae el link para compartir a mano. */
/** Clave de la API pública. `key` solo viene al crearla. */
export interface ApiKey {
  id: string
  name: string
  prefix: string
  created_at: string
  last_used_at: string | null
  key?: string
}

export interface AccessLink {
  emailed: boolean
  link: string | null
  mailEnabled: boolean
}

export interface Production {
  id: string
  title: string
  client: string | null
  description: string | null
  tools: string | null
  status: Status
  position: number
  assignee_id: string | null
  due_date: string | null
  /** true: la ve todo el equipo. false: solo creador, responsable y participantes. */
  open: boolean
  member_ids: string[]
  entity_ids: string[]
  created_by: string
  created_at: string
}

export type OppStatus = 'solicitud' | 'cotizacion' | 'negociacion' | 'ganada' | 'perdida'

/** Oportunidad comercial: solo la ven los administradores. */
export interface Opportunity {
  id: string
  title: string
  status: OppStatus
  position: number
  amount: number | null
  currency: string
  contact: string | null
  source: string | null
  description: string | null
  due_date: string | null
  /** Producción creada al ganarla. */
  production_id: string | null
  entity_ids: string[]
  created_by: string
  created_at: string
}

/** Cliente, marca, agencia, proveedor… asignable a producciones y oportunidades. */
export interface Entity {
  id: string
  name: string
  kind: string
  created_at: string
}

/** Documento de la documentación del equipo: reglas de trabajo para todas las producciones. */
export interface Doc {
  id: string
  slug: string
  title: string
  /** Cuándo leerlo. */
  summary: string | null
  body: string
  position: number
  updated_by: string | null
  updated_by_name: string | null
  created_at: string
  updated_at: string
}

export interface Channel {
  id: string
  name: string
  created_by?: string | null
  created_at: string
}

export interface Message {
  id: string
  channel_id: string | null
  production_id: string | null
  opportunity_id?: string | null
  author_id: string
  body: string
  created_at: string
}

export interface Attachment {
  id: string
  kind: 'file' | 'link'
  name: string
  url: string | null
  storage_path: string | null
  size_bytes: number | null
  mime: string | null
  /** Imágenes: tamaño en píxeles (lo anota el servidor al subirlas; null en las antiguas). */
  width?: number | null
  height?: number | null
  production_id: string | null
  opportunity_id?: string | null
  message_id: string | null
  created_by: string
  created_at: string
}

// Validador: una producción tiene líneas creativas; cada línea, piezas; cada pieza, versiones.
export type PieceStatus = 'borrador' | 'revision' | 'aprobada' | 'enviada' | 'aprobada_cliente' | 'cambios' | 'descartada'
export type VoteValue = 'favor' | 'cambios' | 'contra'
export interface Vote {
  version_id: string
  user_id: string
  value: VoteValue
  comment: string | null
  created_at: string
}
/** Link público vigente de una versión y, si ya respondió, lo que dijo el cliente. */
export interface ReviewLink {
  id: string
  version_id: string
  /** Cuántas piezas lleva el link. */
  pieces?: number
  created_by: string
  created_at: string
  decision: 'aprobada' | 'cambios' | null
  reviewer_name: string | null
  comment: string | null
  responded_at: string | null
  /** `/r/<token>` para volver a copiar el link; null si la cuenta no administra la producción o el link es anterior a guardarlos. */
  path?: string | null
}
export interface PieceComment {
  id: string
  version_id: string
  /** null si lo escribió el cliente desde un link (entonces viene client_name). */
  author_id: string | null
  client_name: string | null
  /** Segundo del video o audio al que apunta; null si es un comentario general. */
  time_seconds: number | null
  body: string
  resolved: boolean
  created_at: string
}
/** Link para el cliente que entrega «Compartir»; `reused` si ya existía. */
export interface SharedLink {
  id: string
  url: string
  path: string
  reused: boolean
}
/** Link vigente de una producción, con sus piezas y material de apoyo. */
export interface ReviewPackage {
  id: string
  created_by: string
  created_at: string
  reviewer_name: string | null
  /** `/r/<token>`; null si la cuenta no administra la producción o el link es anterior a guardarlos. */
  path?: string | null
  items: { version_id: string; number: number; piece: string; line: string; decision: 'aprobada' | 'cambios' | null; comment: string | null; responded_at: string | null }[]
  assets: { id: string; name: string }[]
}
export interface PieceVersion {
  id: string
  piece_id: string
  number: number
  /** null si el adjunto se quitó de la producción. */
  attachment_id: string | null
  note: string | null
  created_by: string
  created_at: string
  votes: Vote[]
  comments: PieceComment[]
  review: ReviewLink | null
}
export interface Piece {
  id: string
  line_id: string
  name: string
  /** Tipo escrito por el equipo: Guion, Storyboard, Montaje 30"… */
  kind: string
  position: number
  status: PieceStatus
  client_note: string | null
  updated_at: string
  versions: PieceVersion[]
}
export interface Line {
  id: string
  production_id: string
  name: string
  position: number
  discarded: boolean
  created_by: string
  created_at: string
  pieces: Piece[]
}

/** Una conversación es un canal, el hilo de una producción o el de una oportunidad. */
export type Conv = { channel_id: string } | { production_id: string } | { opportunity_id: string }

export interface Tables {
  profiles: Profile
  productions: Production
  channels: Channel
  attachments: Attachment
  opportunities: Opportunity
  entities: Entity
  lines: Line
  docs: Doc
}
export type DataTable = keyof Tables
export type AnyTable = DataTable | 'messages'

export type ProductionInput = Pick<Production, 'title' | 'status' | 'position'> &
  Partial<Pick<Production, 'client' | 'description' | 'tools' | 'assignee_id' | 'due_date' | 'open' | 'member_ids' | 'entity_ids'>>
export type ProductionPatch = Partial<Omit<Production, 'id' | 'created_by' | 'created_at'>>

export type OpportunityPatch = Partial<Omit<Opportunity, 'id' | 'created_by' | 'created_at' | 'production_id'>>

export interface AttachTarget {
  production_id: string | null
  message_id: string | null
  opportunity_id?: string | null
}

export interface Backend {
  /** true en modo demo: los datos viven solo en este navegador. */
  demo: boolean

  currentUserId(): Promise<string | null>
  onAuthChange(cb: () => void): () => void
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  /** true mientras el panel no tiene ninguna cuenta: toca crear la del admin. */
  needsSetup(): Promise<boolean>
  setupAdmin(email: string, password: string, name: string): Promise<void>
  /** Pide el correo de recuperación. No revela si el correo existe. */
  requestPasswordReset(email: string): Promise<void>
  /** Define la clave con el token de una invitación o de una recuperación. */
  resetPassword(token: string, password: string): Promise<void>
  changePassword(current: string, next: string): Promise<void>

  fetchTable<K extends DataTable>(table: K): Promise<Tables[K][]>
  /** Avisa qué tabla cambió (propio o de otro usuario) para volver a leerla. */
  subscribe(cb: (table: AnyTable) => void): () => void
  /** El mensaje más reciente de otra persona en un canal o hilo de producción que la cuenta ve. */
  latestMessage(): Promise<{ id: string; created_at: string } | null>
  /**
   * Por canal (`c:<id>`) o hilo de producción (`p:<id>`): la fecha del último mensaje de otra persona
   * (`at`, null si solo escribió la cuenta) y la del último mensaje de cualquiera (`last`).
   */
  messageActivity(): Promise<{ key: string; at: string | null; last: string }[]>

  setMemberActive(id: string, active: boolean): Promise<void>
  inviteMember(email: string, name: string): Promise<AccessLink>
  /** Reenvía la invitación o manda un link para definir una clave nueva. */
  sendMemberAccess(id: string): Promise<AccessLink>

  /** Claves de la API pública del usuario actual. */
  listApiKeys(): Promise<ApiKey[]>
  createApiKey(name: string): Promise<ApiKey>
  revokeApiKey(id: string): Promise<void>

  createProduction(input: ProductionInput): Promise<Production>
  updateProduction(id: string, patch: ProductionPatch): Promise<void>
  deleteProduction(id: string): Promise<void>

  createOpportunity(input: OpportunityPatch & Pick<Opportunity, 'title' | 'status' | 'position'>): Promise<Opportunity>
  updateOpportunity(id: string, patch: OpportunityPatch): Promise<void>
  deleteOpportunity(id: string): Promise<void>
  /** Crea la producción de una oportunidad ganada y devuelve esa producción. */
  convertOpportunity(id: string, opts: { member_ids: string[]; assignee_id: string | null }): Promise<Production>

  createEntity(name: string, kind: string): Promise<Entity>
  updateEntity(id: string, patch: Partial<Pick<Entity, 'name' | 'kind'>>): Promise<void>
  deleteEntity(id: string): Promise<void>

  createDoc(input: Pick<Doc, 'slug' | 'title'> & Partial<Pick<Doc, 'summary' | 'body'>>): Promise<Doc>
  updateDoc(id: string, patch: Partial<Pick<Doc, 'title' | 'summary' | 'body' | 'position'>>): Promise<void>
  deleteDoc(id: string): Promise<void>

  createChannel(name: string): Promise<Channel>
  renameChannel(id: string, name: string): Promise<void>
  /** Borra el canal con sus mensajes y adjuntos. */
  deleteChannel(id: string): Promise<void>

  createLine(production_id: string, name: string): Promise<Line>
  updateLine(id: string, patch: { name?: string; discarded?: boolean }): Promise<void>
  deleteLine(id: string): Promise<void>
  /** Pieza nueva en una línea; con adjunto nace con su v1. */
  createPiece(line_id: string, input: { name: string; kind: string; attachment_id?: string | null; note?: string | null }): Promise<void>
  /** Nueva versión de una pieza, a partir de un adjunto de la producción. Toma el número siguiente. */
  addVersion(piece_id: string, input: { attachment_id: string; note: string | null }): Promise<void>
  deletePiece(id: string): Promise<void>
  deleteVersion(id: string): Promise<void>
  /** `value` null retira el voto propio. */
  vote(version_id: string, value: VoteValue | null, comment: string | null): Promise<void>
  updatePiece(id: string, patch: { name?: string; kind?: string; status?: PieceStatus; client_note?: string | null; line_id?: string }): Promise<void>
  /** Crea el link público; la dirección completa solo se entrega esta vez. */
  createReviewLink(version_id: string): Promise<{ id: string; url: string }>
  revokeReviewLink(id: string): Promise<void>
  /** Link con varias piezas (una versión de cada una) y adjuntos de apoyo. */
  createReviewPackage(production_id: string, version_ids: string[], attachment_ids: string[]): Promise<{ id: string; url: string }>
  listReviewLinks(production_id: string): Promise<ReviewPackage[]>
  /** «Compartir»: el link vigente que lleva solo esa versión, o uno nuevo. */
  shareVersion(version_id: string): Promise<SharedLink>
  /** «Compartir» un adjunto: su versión si es la última de una pieza; si no, el archivo solo. */
  shareAttachment(attachment_id: string): Promise<SharedLink>
  addComment(version_id: string, body: string, time_seconds: number | null): Promise<void>
  resolveComment(id: string, resolved: boolean): Promise<void>
  deleteComment(id: string): Promise<void>

  listMessages(conv: Conv): Promise<Message[]>
  sendMessage(conv: Conv, body: string): Promise<Message>
  deleteMessage(id: string): Promise<void>

  addLink(url: string, name: string, target: AttachTarget): Promise<void>
  uploadFile(file: File, target: AttachTarget): Promise<void>
  deleteAttachment(att: Attachment): Promise<void>
  /** URL temporal para abrir un archivo adjunto. */
  fileUrl(att: Attachment): Promise<string>
}
