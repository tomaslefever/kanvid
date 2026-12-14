import { playMessageSound } from './lib/sound'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { backend } from './lib/backend'
import type { Attachment, Channel, DataTable, Entity, Line, Opportunity, OppStatus, Production, Profile, Status } from './lib/types'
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

interface Data {
  profiles: Profile[]
  productions: Production[]
  channels: Channel[]
  attachments: Attachment[]
  opportunities: Opportunity[]
  entities: Entity[]
  lines: Line[]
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
}

const TABLES: DataTable[] = ['profiles', 'productions', 'channels', 'attachments', 'opportunities', 'entities', 'lines']
const EMPTY: Data = { profiles: [], productions: [], channels: [], attachments: [], opportunities: [], entities: [], lines: [] }

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null | undefined>(undefined)
  const [data, setData] = useState<Data>(EMPTY)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [view, setViewState] = useState<View>({ type: 'board' })
  const [origin, setOrigin] = useState<'board' | 'gallery'>('board')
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
    const checkMessages = () =>
      (checking = checking.then(async () => {
        const m = await backend.latestMessage().catch(() => null)
        if (!live || !m || last === null || m.created_at <= last) return
        last = m.created_at
        if (document.visibilityState === 'visible') playMessageSound()
      }))
    const off = backend.subscribe((t) => {
      if (t !== 'messages') void refresh(t)
      else void checkMessages()
    })
    return () => {
      live = false
      off()
    }
    // `approved` relanza la carga y la suscripción cuando un admin aprueba la cuenta.
  }, [userId, approved, refresh, setView])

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
    }
  }, [data, userId, loaded, error, view, setView, origin, refresh, moveProduction, moveOpportunity])

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore fuera de StoreProvider')
  return s
}
