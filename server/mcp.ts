import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'

// Servidor MCP del panel (Streamable HTTP, sin estado) montado en /mcp.
// Cada herramienta llama a la API pública /api/v1 con la clave de quien se conecta,
// así que valen exactamente los mismos permisos y validaciones.

/** Llama a /api/v1 dentro del mismo proceso con la clave de la conexión. */
export type ApiCall = (method: string, path: string, body?: unknown) => Promise<Response>

const STATUSES = ['brief', 'generacion', 'edicion', 'revision', 'entregado'] as const
const STATUS_LABEL: Record<string, string> = {
  brief: 'Brief',
  generacion: 'Generación IA',
  edicion: 'Edición / post',
  revision: 'Revisión',
  entregado: 'Entregado',
}

const INSTRUCTIONS = `Panel de producciones generadas con IA: un tablero kanban más chat de equipo.
Cada producción es una tarjeta en una columna (status: brief → generacion → edicion → revision → entregado) y tiene su propio hilo de mensajes; además hay canales generales.
Flujo habitual: ver_tablero o buscar_producciones para encontrar el id → ver_produccion para el detalle → editar_produccion para moverla o cambiarla → enviar_mensaje en su hilo para dejar constancia.
Los ids son UUID: nunca los inventes; búscalos primero. Para asignar a alguien, usa listar_miembros.
Todo lo que escribas queda a nombre de la cuenta dueña de la clave y lo ve el equipo en tiempo real.
Antes de eliminar una producción, un mensaje o un adjunto, confirma con el usuario: no se puede deshacer.`

const id = (what: string) => z.string().uuid().describe(`Id (UUID) de ${what}.`)
const status = z.enum(STATUSES).describe('Columna del tablero: brief, generacion, edicion, revision o entregado.')
const productionFields = {
  title: z.string().min(1).max(200).describe('Título de la producción.'),
  client: z.string().max(200).nullable().describe('Cliente o marca.'),
  description: z.string().max(8000).nullable().describe('Brief o descripción.'),
  tools: z.string().max(300).nullable().describe('Herramientas o modelos de IA usados, texto libre (p. ej. "Seedance, Nano Banana").'),
  status,
  assignee_id: z.string().uuid().nullable().describe('Id del miembro responsable (ver listar_miembros); null para dejarla sin responsable.'),
  due_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .describe('Fecha de entrega, AAAA-MM-DD; null para quitarla.'),
}
const conversation = {
  channel_id: z.string().uuid().optional().describe('Id del canal. Indica channel_id o production_id, no ambos.'),
  production_id: z.string().uuid().optional().describe('Id de la producción, para su hilo.'),
}
const link = z.object({
  url: z.string().url().describe('Dirección http(s): Drive, Dropbox, Frame.io…'),
  name: z.string().max(200).optional().describe('Nombre a mostrar; por defecto, el dominio.'),
})

type Row = Record<string, unknown>
type Result = { content: { type: 'text'; text: string }[]; isError?: boolean }

const ok = (data: unknown): Result => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 1) }] })
const qs = (params: Record<string, unknown>) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

function build(call: ApiCall) {
  class ApiError extends Error {}

  async function api<T = Row>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await call(method, path, body)
    const data = await res.json().catch(() => null)
    if (!res.ok) throw new ApiError(data?.error ?? `Error ${res.status}`)
    return data as T
  }

  /** Envuelve una herramienta: los errores de la API vuelven como resultado con isError. */
  const run =
    <A>(fn: (args: A) => Promise<unknown>) =>
    async (args: A): Promise<Result> => {
      try {
        return ok(await fn(args))
      } catch (e) {
        if (e instanceof ApiError) return { ...ok(e.message), isError: true }
        throw e
      }
    }

  async function names() {
    const members = await api<Row[]>('GET', '/members')
    const map = new Map(members.map((m) => [m.id as string, m.full_name as string]))
    return (uid: unknown) => (typeof uid === 'string' ? (map.get(uid) ?? null) : null)
  }
  /** Tarjeta con nombres legibles además de los ids. */
  const card = (p: Row, name: (uid: unknown) => string | null) => ({
    ...p,
    status_label: STATUS_LABEL[p.status as string],
    assignee_name: name(p.assignee_id),
    created_by_name: name(p.created_by),
  })
  const message = (m: Row, name: (uid: unknown) => string | null) => ({ ...m, author_name: name(m.author_id) })

  const server = new McpServer({ name: 'panel-producciones', version: '1.0.0' }, { instructions: INSTRUCTIONS })
  const read = { readOnlyHint: true, openWorldHint: false }
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  const destroy = { readOnlyHint: false, destructiveHint: true, openWorldHint: false }

  server.registerTool(
    'ver_tablero',
    {
      title: 'Ver tablero',
      description: 'Estado completo del tablero: todas las producciones agrupadas por columna, en orden, con responsable y fecha de entrega. Empieza aquí para un panorama o un reporte.',
      inputSchema: {},
      annotations: read,
    },
    run(async () => {
      const [list, name] = await Promise.all([api<Row[]>('GET', '/productions'), names()])
      const today = new Date().toISOString().slice(0, 10)
      return {
        today,
        total: list.length,
        columns: STATUSES.map((s) => {
          const cards = list.filter((p) => p.status === s)
          return {
            status: s,
            label: STATUS_LABEL[s],
            count: cards.length,
            productions: cards.map((p) => ({
              id: p.id,
              title: p.title,
              client: p.client,
              tools: p.tools,
              assignee_name: name(p.assignee_id),
              due_date: p.due_date,
              overdue: s !== 'entregado' && typeof p.due_date === 'string' && p.due_date < today,
            })),
          }
        }),
      }
    }),
  )

  server.registerTool(
    'buscar_producciones',
    {
      title: 'Buscar producciones',
      description: 'Busca producciones por texto (título, cliente o descripción), columna o responsable. Sin filtros devuelve todas. Úsala para obtener el id de una producción a partir de su nombre.',
      inputSchema: {
        q: z.string().max(200).optional().describe('Texto a buscar.'),
        status: status.optional(),
        assignee_id: z.string().uuid().optional().describe('Solo las de este responsable.'),
      },
      annotations: read,
    },
    run(async (a: { q?: string; status?: string; assignee_id?: string }) => {
      const [list, name] = await Promise.all([api<Row[]>('GET', `/productions${qs(a)}`), names()])
      return list.map((p) => card(p, name))
    }),
  )

  server.registerTool(
    'ver_produccion',
    {
      title: 'Ver producción',
      description: 'Detalle de una producción: sus datos, sus adjuntos (links y archivos) y los últimos mensajes de su hilo.',
      inputSchema: { id: id('la producción'), messages: z.number().int().min(0).max(100).optional().describe('Cuántos mensajes recientes incluir (por defecto 20).') },
      annotations: read,
    },
    run(async (a: { id: string; messages?: number }) => {
      const n = a.messages ?? 20
      const [p, name, thread] = await Promise.all([
        api('GET', `/productions/${a.id}`),
        names(),
        n > 0 ? api<Row[]>('GET', `/messages${qs({ production_id: a.id, limit: n })}`) : Promise.resolve([]),
      ])
      return { ...card(p, name), recent_messages: thread.map((m) => message(m, name)) }
    }),
  )

  server.registerTool(
    'crear_produccion',
    {
      title: 'Crear producción',
      description: 'Crea una tarjeta en el tablero. Solo el título es obligatorio; por defecto entra en la columna brief.',
      inputSchema: {
        title: productionFields.title,
        client: productionFields.client.optional(),
        description: productionFields.description.optional(),
        tools: productionFields.tools.optional(),
        status: status.optional(),
        assignee_id: productionFields.assignee_id.optional(),
        due_date: productionFields.due_date.optional(),
      },
      annotations: write,
    },
    run(async (a: Row) => card(await api('POST', '/productions', a), await names())),
  )

  server.registerTool(
    'editar_produccion',
    {
      title: 'Editar o mover producción',
      description: 'Cambia datos de una producción o la mueve de columna (status). Solo se modifican los campos enviados.',
      inputSchema: {
        id: id('la producción'),
        title: productionFields.title.optional(),
        client: productionFields.client.optional(),
        description: productionFields.description.optional(),
        tools: productionFields.tools.optional(),
        status: status.optional(),
        assignee_id: productionFields.assignee_id.optional(),
        due_date: productionFields.due_date.optional(),
      },
      annotations: { ...write, idempotentHint: true },
    },
    run(async ({ id: pid, ...patch }: Row) => {
      if (!Object.keys(patch).length) throw new ApiError('Indica al menos un campo a cambiar')
      return card(await api('PATCH', `/productions/${pid}`, patch), await names())
    }),
  )

  server.registerTool(
    'eliminar_produccion',
    {
      title: 'Eliminar producción',
      description: 'Elimina una producción con todo su hilo y sus adjuntos. No se puede deshacer: confirma antes con el usuario.',
      inputSchema: { id: id('la producción') },
      annotations: destroy,
    },
    run(async (a: { id: string }) => {
      await api('DELETE', `/productions/${a.id}`)
      return 'Producción eliminada.'
    }),
  )

  server.registerTool(
    'listar_miembros',
    {
      title: 'Listar miembros',
      description: 'Miembros del equipo con su id, nombre, correo y rol. Sirve para asignar responsables y para saber quién es la cuenta conectada (campo "yo").',
      inputSchema: {},
      annotations: read,
    },
    run(async () => {
      const [members, me] = await Promise.all([api<Row[]>('GET', '/members'), api('GET', '/me')])
      return members.map((m) => ({ ...m, yo: m.id === me.id }))
    }),
  )

  server.registerTool(
    'listar_canales',
    { title: 'Listar canales', description: 'Canales generales del chat (aparte de los hilos de cada producción).', inputSchema: {}, annotations: read },
    run(() => api('GET', '/channels')),
  )

  server.registerTool(
    'crear_canal',
    {
      title: 'Crear canal',
      description: 'Crea un canal de chat.',
      inputSchema: { name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/).describe('Nombre en minúsculas, números y guiones, sin espacios (p. ej. "entregas-cliente").') },
      annotations: write,
    },
    run((a: { name: string }) => api('POST', '/channels', a)),
  )

  server.registerTool(
    'leer_mensajes',
    {
      title: 'Leer mensajes',
      description: 'Mensajes de un canal o del hilo de una producción, del más antiguo al más nuevo, con autor y adjuntos. Devuelve los más recientes; para ir más atrás, pasa en "before" el created_at del primero recibido.',
      inputSchema: {
        ...conversation,
        limit: z.number().int().min(1).max(500).optional().describe('Cuántos mensajes (por defecto 50).'),
        before: z.string().optional().describe('Fecha ISO 8601; solo mensajes anteriores.'),
      },
      annotations: read,
    },
    run(async (a: Row) => {
      const [list, name] = await Promise.all([api<Row[]>('GET', `/messages${qs({ limit: 50, ...a })}`), names()])
      return list.map((m) => message(m, name))
    }),
  )

  server.registerTool(
    'enviar_mensaje',
    {
      title: 'Enviar mensaje',
      description: 'Escribe en un canal o en el hilo de una producción. Puede adjuntar links en el mismo mensaje. El equipo lo ve al instante, a nombre de la cuenta conectada.',
      inputSchema: {
        ...conversation,
        body: z.string().max(8000).describe('Texto del mensaje.'),
        links: z.array(link).max(10).optional().describe('Links a adjuntar al mensaje.'),
      },
      annotations: write,
    },
    run((a: Row) => api('POST', '/messages', a)),
  )

  server.registerTool(
    'eliminar_mensaje',
    {
      title: 'Eliminar mensaje',
      description: 'Elimina un mensaje propio (un admin puede eliminar cualquiera), con sus adjuntos. No se puede deshacer.',
      inputSchema: { id: id('el mensaje') },
      annotations: destroy,
    },
    run(async (a: { id: string }) => {
      await api('DELETE', `/messages/${a.id}`)
      return 'Mensaje eliminado.'
    }),
  )

  server.registerTool(
    'adjuntar_link',
    {
      title: 'Adjuntar link',
      description: 'Adjunta un link (carpeta de Drive, Frame.io, Dropbox, entrega final…) directamente a una producción, visible en su ficha. Para un link dentro de la conversación usa enviar_mensaje con "links".',
      inputSchema: { production_id: id('la producción'), url: link.shape.url, name: link.shape.name },
      annotations: write,
    },
    run((a: Row) => api('POST', '/attachments/link', a)),
  )

  server.registerTool(
    'quitar_adjunto',
    {
      title: 'Quitar adjunto',
      description: 'Quita un adjunto propio (link o archivo) de una producción o mensaje. No se puede deshacer.',
      inputSchema: { id: id('el adjunto') },
      annotations: destroy,
    },
    run(async (a: { id: string }) => {
      await api('DELETE', `/attachments/${a.id}`)
      return 'Adjunto quitado.'
    }),
  )

  return server
}

/** Atiende una petición MCP. Sin estado: cada petición usa un servidor y un transporte nuevos. */
export async function handleMcp(request: Request, call: ApiCall): Promise<Response> {
  const server = build(call)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request)
}
