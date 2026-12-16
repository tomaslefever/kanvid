import { playMessageSound } from './lib/sound'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { backend } from './lib/backend'
import type { Attachment, Channel, DataTable, Doc, Entity, Line, Opportunity, OppStatus, Production, Profile, Status } from './lib/types'
import { errMsg } from './lib/util'

export type View =
  | { type: 'board' }
  | { type: 'gallery' }
  | { type: 'channel'; id: string }
  | { type: 'production'; id: string }
  | { type: 'team' }
  | { type: 'opportunities' }
  | { type: 'opportunity'; id: string }
  | { type: 'entities' }
  | { type: 'doc'; id: string }

interface Data {
  profiles: Profile[]
  productions: Production[]
  channels: Channel[]
  attachments: Attachment[]
  opportunities: Opportunity[]
  entities: Entity[]
  lines: Line[]
  docs: Doc[]
}

interface Store extends Data {
  /** undefined mientras se resuelve la sesión; null sin sesión. */
  userId: string | null | undefined
  me: Profile | null
  loaded: boolean
  error: string | null
  setError(e: string | null): void
  view: View
  setView(v: View): void
  /** Lista desde la que se abrió la producción a la vista: a ella vuelve el botón de atrás. */
  origin: 'board' | 'gallery'
  refresh(table: DataTable): Promise<void>
  profileById(id: string | null): Profile | undefined
  moveProduction(id: string, status: Status, position: number): void
  moveOpportunity(id: string, status: OppStatus, position: number): void
  entityById(id: string): Entity | undefined
  /** El canal (`c:<id>`) o hilo (`p:<id>`) tiene mensajes de otros que aún no se abrieron. */
  unread(key: string): boolean
  /** Fecha del último mensaje (de cualquiera) en el canal o hilo; undefined si no tiene. */
  lastMessageAt(key: string): string | undefined
}

/** Clave de la conversación que se está viendo, si la vista es un canal o una producción. */
const viewKey = (v: View) => (v.type === 'channel' ? `c:${v.id}` : v.type === 'production' ? `p:${v.id}` : null)

/**
 * Lo leído se guarda en este navegador, por cuenta: hasta qué mensaje ajeno se abrió cada
 * conversación. `since` es cuándo empezó a contar: lo anterior no aparece como nuevo.
 */
type Reads = { since: string; at: Record<string, string> }
const readsKey = (userId: string) => `panel-leidos-${userId}`
function loadReads(userId: string): Reads | null {
  try {
    const r = JSON.parse(localStorage.getItem(readsKey(userId)) ?? 'null') as Reads | null
    return r && typeof r.since === 'string' && r.at && typeof r.at === 'object' ? r : null
  } catch {
    return null
  }
}

const TABLES: DataTable[] = ['profiles', 'productions', 'channels', 'attachments', 'opportunities', 'entities', 'lines', 'docs']
const EMPTY: Data = { profiles: [], productions: [], channels: [], attachments: [], opportunities: [], entities: [], lines: [], docs: [] }

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null | undefined>(undefined)
  const [data, setData] = useState<Data>(EMPTY)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [view, setViewState] = useState<View>({ type: 'board' })
  const [origin, setOrigin] = useState<'board' | 'gallery'>('board')
  const [activity, setActivity] = useState<Record<string, string>>({})
  const [lastAt, setLastAt] = useState<Record<string, string>>({})
  const [reads, setReads] = useState<Reads | null>(null)
  const setView = useCallback((v: View) => {
    if (v.type === 'board' || v.type === 'gallery') setOrigin(v.type)
    setViewState(v)
  }, [])

  useEffect(() => {
    const sync = () => void backend.currentUserId().then(setUserId)
    sync()
    return backend.onAuthChange(sync)
  }, [])

  const refresh = useCallback(async (table: DataTable) => {
    try {
      const rows = await backend.fetchTable(table)
      setData((d) => ({ ...d, [table]: rows }))
    } catch (e) {
      setError(errMsg(e))
    }
  }, [])

  const approved = data.profiles.find((p) => p.id === userId)?.active ?? false

  useEffect(() => {
    if (!userId) {
      setData(EMPTY)
      setLoaded(false)
      setView({ type: 'board' })
      return
    }
    let live = true
    void Promise.all(TABLES.map(refresh)).then(() => live && setLoaded(true))
    // Mensaje nuevo de otra persona, en cualquier canal o hilo: suena si la pestaña está a la vista.
    let last: string | null = null
    let checking: Promise<void> = backend.latestMessage().then(
      (m) => void (last = m?.created_at ?? ''),
      () => void (last = ''),
    )
    // Hilos con mensajes nuevos: la primera vez en este navegador, lo que ya había cuenta como leído.
    const checkActivity = () =>
      backend.messageActivity().then(
        (rows) => {
          if (!live) return
          const map = Object.fromEntries(rows.filter((r) => r.at).map((r) => [r.key, r.at as string]))
          setActivity(map)
          setLastAt(Object.fromEntries(rows.map((r) => [r.key, r.last])))
          setReads((cur) => {
            if (cur) return cur
            const saved = loadReads(userId)
            if (saved) return saved
            const first: Reads = { since: new Date().toISOString(), at: map }
            localStorage.setItem(readsKey(userId), JSON.stringify(first))
            return first
          })
        },
        () => {},
      )
    void checkActivity()
    const checkMessages = () =>
      (checking = checking.then(async () => {
        const m = await backend.latestMessage().catch(() => null)
        if (!live || !m || last === null || m.created_at <= last) return
        last = m.created_at
        if (document.visibilityState === 'visible') playMessageSound()
      }))
    const off = backend.subscribe((t) => {
      if (t !== 'messages') void refresh(t)
      else {
        void checkMessages()
        void checkActivity()
      }
    })
    return () => {
      live = false
      off()
      setReads(null)
      setActivity({})
      setLastAt({})
    }
    // `approved` relanza la carga y la suscripción cuando un admin aprueba la cuenta.
  }, [userId, approved, refresh, setView])

  // La conversación abierta queda leída, también cuando llegan mensajes mientras se mira,
  // pero solo con la pestaña a la vista.
  const openKey = viewKey(view)
  useEffect(() => {
    if (!userId || !openKey) return
    const mark = () => {
      const at = activity[openKey]
      if (!at || document.visibilityState !== 'visible') return
      setReads((cur) => {
        if (!cur || (cur.at[openKey] ?? '') >= at) return cur
        const next = { ...cur, at: { ...cur.at, [openKey]: at } }
        localStorage.setItem(readsKey(userId), JSON.stringify(next))
        return next
      })
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [userId, openKey, activity])

  // Mientras la cuenta está pendiente no hay tiempo real: se consulta cada 5 s.
  useEffect(() => {
    if (!userId || !loaded || approved) return
    const t = setInterval(() => void refresh('profiles'), 5000)
    return () => clearInterval(t)
  }, [userId, loaded, approved, refresh])

  const moveProduction = useCallback(
    (id: string, status: Status, position: number) => {
      // Optimista: la tarjeta se mueve al soltarla; si falla, se relee la tabla.
      setData((d) => ({
        ...d,
        productions: d.productions.map((p) => (p.id === id ? { ...p, status, position } : p)),
      }))
      backend.updateProduction(id, { status, position }).catch((e) => {
        setError(errMsg(e))
        void refresh('productions')
      })
    },
    [refresh],
  )

  const moveOpportunity = useCallback(
    (id: string, status: OppStatus, position: number) => {
      setData((d) => ({ ...d, opportunities: d.opportunities.map((o) => (o.id === id ? { ...o, status, position } : o)) }))
      backend.updateOpportunity(id, { status, position }).catch((e) => {
        setError(errMsg(e))
        void refresh('opportunities')
      })
    },
    [refresh],
  )

  const store = useMemo<Store>(() => {
    const byId = new Map(data.profiles.map((p) => [p.id, p]))
    const entities = new Map(data.entities.map((e) => [e.id, e]))
    return {
      ...data,
      userId,
      me: (userId && byId.get(userId)) || null,
      loaded,
      error,
      setError,
      view,
      setView,
      origin,
      refresh,
      profileById: (id) => (id ? byId.get(id) : undefined),
      moveProduction,
      moveOpportunity,
      entityById: (id) => entities.get(id),
      unread: (key) => {
        const at = activity[key]
        return !!at && !!reads && at > (reads.at[key] ?? reads.since)
      },
      lastMessageAt: (key) => lastAt[key],
    }
  }, [data, userId, loaded, error, view, setView, origin, refresh, moveProduction, moveOpportunity, activity, reads, lastAt])

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore fuera de StoreProvider')
  return s
}
