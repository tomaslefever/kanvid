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
  production_id: string | null
  opportunity_id?: string | null
  message_id: string | null
  created_by: string
  created_at: string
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

  createChannel(name: string): Promise<Channel>
  renameChannel(id: string, name: string): Promise<void>
  /** Borra el canal con sus mensajes y adjuntos. */
  deleteChannel(id: string): Promise<void>

  listMessages(conv: Conv): Promise<Message[]>
  sendMessage(conv: Conv, body: string): Promise<Message>
  deleteMessage(id: string): Promise<void>

  addLink(url: string, name: string, target: AttachTarget): Promise<void>
  uploadFile(file: File, target: AttachTarget): Promise<void>
  deleteAttachment(att: Attachment): Promise<void>
  /** URL temporal para abrir un archivo adjunto. */
  fileUrl(att: Attachment): Promise<string>
}
