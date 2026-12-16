import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

// Servidor MCP del panel (Streamable HTTP, sin estado) montado en /mcp.
// Cada herramienta llama a la API pública /api/v1 con la clave de quien se conecta,
// así que valen exactamente los mismos permisos y validaciones.

/** Llama a /api/v1 dentro del mismo proceso con la clave de la conexión. */
export type ApiCall = (method: string, path: string, body?: unknown) => Promise<Response>
/** Igual, pero el cuerpo viaja tal cual (para subir un documento de texto). */
export type RawCall = (method: string, path: string, body: string, contentType: string) => Promise<Response>

// Guías de trabajo (guion, storyboard…): un Markdown por guía en server/guides.
type Guide = { name: string; title: string; when: string; body: string }
const GUIDES_DIR = path.join(import.meta.dirname, 'guides')
const GUIDES: Guide[] = readdirSync(GUIDES_DIR)
  .filter((f) => f.endsWith('.md'))
  .sort()
  .map((f) => {
    const raw = readFileSync(path.join(GUIDES_DIR, f), 'utf8').replace(/\r\n/g, '\n')
    const head = raw.match(/^---\n([\s\S]*?)\n---\n/)
    const meta = (k: string) => head?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1].trim() ?? ''
    return { name: f.slice(0, -3), title: meta('title') || f.slice(0, -3), when: meta('when'), body: raw.slice(head?.[0].length ?? 0).trim() }
  })
const GUIDE_NAMES = GUIDES.map((g) => g.name) as [string, ...string[]]
const DOC_EXT = /\.(md|markdown|txt|srt|vtt|csv|json)$/i
const MAX_DOC = 400_000

const STATUSES = ['brief', 'generacion', 'edicion', 'revision', 'entregado'] as const
const STATUS_LABEL: Record<string, string> = {
  brief: 'Brief',
  generacion: 'Generación IA',
  edicion: 'Edición / post',
  revision: 'Revisión',
  entregado: 'Entregado',
}

const INSTRUCTIONS = `Panel de producciones generadas con IA: un tablero kanban más chat de equipo.
Documentación del equipo: antes de empezar o retomar una producción, revisa listar_documentacion y lee con leer_documentacion lo que aplique (método y etapas, líneas editoriales, tipos de edición, modelos de generación). Son reglas obligatorias y mandan sobre instrucciones antiguas de un hilo; si una producción necesita salirse de ellas, pregunta al usuario. Las guías (leer_guia) definen el formato de cada documento; la documentación define cómo trabajamos.
Cada producción es una tarjeta en una columna (status: brief → generacion → edicion → revision → entregado) y tiene su propio hilo de mensajes; además hay canales generales.
Flujo habitual: ver_tablero o buscar_producciones para encontrar el id → ver_produccion para el detalle → editar_produccion para moverla o cambiarla → enviar_mensaje en su hilo para dejar constancia.
Los ids son UUID: nunca los inventes; búscalos primero. Para asignar a alguien, usa listar_miembros.
Todo lo que escribas queda a nombre de la cuenta dueña de la clave y lo ve el equipo en tiempo real.
Visibilidad: una producción la ven quien la creó, su responsable, sus participantes (member_ids) y los administradores; con open=true la ve todo el equipo. La cuenta conectada solo alcanza lo que ve en el panel.
Las entidades son clientes, marcas, agencias o proveedores que se asignan a las producciones (entity_ids): búscalas con listar_entidades.
Antes de eliminar una producción, un mensaje o un adjunto, confirma con el usuario: no se puede deshacer.
Documentos de una producción (guion, storyboard): son archivos Markdown adjuntos a su tarjeta y tienen formato propio. Antes de escribir o convertir uno, lee su guía con leer_guia (listar_guias dice cuál toca); se leen con leer_documento y se guardan con guardar_documento. Orden habitual desde que una producción entra a Brief: guion → storyboard (el guion con el still de cada escena) → tomas y audios por escena → entrega. Si la pieza necesita dirección (de cine, anime, stop motion…) (spot, comercial, personajes o producto héroe), entre el guion y el storyboard va la lista de planos de la guía lista-de-planos, que se aprueba antes de generar frames. Las guías de este panel solo definen formato, nombres de archivo y registro: la dirección creativa (look, lentes, cámara, prompts) y la generación se hacen con Openfield y sus skills.
Piezas y versiones: cada producción tiene líneas creativas (propuestas que avanzan en paralelo) y cada línea tiene las piezas que haga falta, con nombre y tipo libres (Guion, Storyboard, Montaje 30", Locución…). Cada pieza guarda versiones numeradas que apuntan a adjuntos de la tarjeta; el equipo vota cada versión (favor, cambios, contra) y la pieza tiene estado: borrador, revision (interna), aprobada (interna), enviada (al cliente), aprobada_cliente, cambios, descartada. ver_propuestas muestra todo; crear_linea abre una propuesta; crear_pieza agrega una pieza a una línea; agregar_version suma una versión a una pieza existente. Después de guardar_documento, regístralo siempre: mira la lista «pieces» que devuelve y decide si es versión nueva de una (agregar_version) o una pieza nueva (crear_pieza); si dudas entre dos piezas de nombre parecido, pregunta al usuario. comentar_version deja un comentario del equipo (con el segundo del video o audio si aplica); los del cliente llegan por su link y se leen en ver_propuestas. votar_version deja el voto de la cuenta; cambiar_estado_pieza solo lo puede un admin o quien creó o tiene a cargo la producción. No descartes ni apruebes por tu cuenta: eso lo decide el equipo.
Archivos de más de 20 MB no caben en el panel: van a Google Drive compartidos como «Cualquier persona con el enlace» y se adjunta el link (adjuntar_link); el panel muestra su miniatura y los reproduce.`

const ADMIN_INSTRUCTIONS = `
La cuenta conectada es administradora, así que además maneja lo comercial, que el resto del equipo no ve:
Oportunidades: solicitudes y cotizaciones en etapas (status: solicitud → cotizacion → negociacion → ganada / perdida), con monto, contacto, origen, hilo y adjuntos propios. ver_oportunidades para el embudo → ver_oportunidad para el detalle → editar_oportunidad para moverla de etapa → convertir_oportunidad cuando se gana, que crea la producción en Brief (sin el monto ni el hilo comercial).
Nunca copies montos, cotizaciones ni mensajes de una oportunidad al hilo de una producción o a un canal: ahí los lee el equipo.
Entidades: crear_entidad, editar_entidad y eliminar_entidad administran el catálogo.`

const OPP_STATUSES = ['solicitud', 'cotizacion', 'negociacion', 'ganada', 'perdida'] as const
const OPP_LABEL: Record<string, string> = {
  solicitud: 'Solicitud',
  cotizacion: 'Cotización enviada',
  negociacion: 'Negociación',
  ganada: 'Ganada',
  perdida: 'Perdida',
}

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
const ids = (what: string) => z.array(z.string().uuid()).max(100).describe(what)
const sharing = {
  member_ids: ids('Participantes: ids de los miembros que pueden ver la producción (ver listar_miembros). Reemplaza la lista completa; [] la deja sin participantes. Solo un admin.'),
  entity_ids: ids('Entidades asignadas (ver listar_entidades). Reemplaza la lista completa.'),
  open: z.boolean().describe('true: la ve todo el equipo; false: solo quien la creó, su responsable, los participantes y los admins. Solo un admin puede cambiarlo.'),
}
const oppStatus = z.enum(OPP_STATUSES).describe('Etapa comercial: solicitud, cotizacion, negociacion, ganada o perdida.')
const opportunityFields = {
  title: z.string().min(1).max(200).describe('Título de la oportunidad.'),
  status: oppStatus,
  amount: z.number().min(0).nullable().describe('Monto cotizado, sin separadores (2400000); null para quitarlo.'),
  currency: z.string().regex(/^[A-Za-z]{3}$/).describe('Moneda del monto, código de 3 letras (CLP por defecto, USD, EUR, CLF para UF).'),
  contact: z.string().max(200).nullable().describe('Persona de contacto.'),
  source: z.string().max(200).nullable().describe('De dónde llegó: referido, web, licitación…'),
  description: z.string().max(8000).nullable().describe('Qué piden, alcance, condiciones.'),
  due_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .describe('Fecha estimada de cierre, AAAA-MM-DD; null para quitarla.'),
  entity_ids: ids('Entidades asignadas (ver listar_entidades). Reemplaza la lista completa.'),
}
const entityFields = {
  name: z.string().min(1).max(120).describe('Nombre de la entidad.'),
  kind: z.string().min(1).max(40).describe('Tipo, texto libre: Cliente, Marca, Agencia, Proveedor… Por defecto, Cliente.'),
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

function build(call: ApiCall, raw: RawCall, admin: boolean, origin = '') {
  const conversation = {
    channel_id: z.string().uuid().optional().describe(`Id del canal. Indica solo uno: channel_id${admin ? ', production_id u opportunity_id' : ' o production_id'}.`),
    production_id: z.string().uuid().optional().describe('Id de la producción, para su hilo.'),
    ...(admin ? { opportunity_id: z.string().uuid().optional().describe('Id de la oportunidad, para su hilo comercial (solo lo ven los admins).') } : {}),
  }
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
  type Names = Awaited<ReturnType<typeof names>>
  /** Nombres de las entidades que la cuenta puede ver. */
  async function entityNames() {
    const list = await api<Row[]>('GET', '/entities')
    const map = new Map(list.map((e) => [e.id as string, `${e.name} (${e.kind})`]))
    return (list_: unknown) => (Array.isArray(list_) ? list_.map((x) => map.get(x as string)).filter(Boolean) : [])
  }
  type Entities = Awaited<ReturnType<typeof entityNames>>
  /** Tarjeta con nombres legibles además de los ids. */
  const card = (p: Row, name: Names, ents?: Entities) => ({
    ...p,
    status_label: STATUS_LABEL[p.status as string],
    assignee_name: name(p.assignee_id),
    created_by_name: name(p.created_by),
    member_names: Array.isArray(p.member_ids) ? p.member_ids.map(name).filter(Boolean) : [],
    ...(ents ? { entity_names: ents(p.entity_ids) } : {}),
    visibility: p.open ? 'todo el equipo' : 'quien la creó, su responsable, los participantes y los admins',
  })
  const deal = (o: Row, name: Names, ents: Entities) => ({
    ...o,
    status_label: OPP_LABEL[o.status as string],
    created_by_name: name(o.created_by),
    entity_names: ents(o.entity_ids),
  })
  const message = (m: Row, name: (uid: unknown) => string | null) => ({ ...m, author_name: name(m.author_id) })

  const server = new McpServer({ name: 'panel-producciones', version: '1.0.0' }, { instructions: admin ? INSTRUCTIONS + ADMIN_INSTRUCTIONS : INSTRUCTIONS })
  const read = { readOnlyHint: true, openWorldHint: false }
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  const destroy = { readOnlyHint: false, destructiveHint: true, openWorldHint: false }

  server.registerTool(
    'ver_tablero',
    {
      title: 'Ver tablero',
      description: 'Estado completo del tablero: las producciones que la cuenta puede ver, agrupadas por columna, en orden, con responsable y fecha de entrega. Empieza aquí para un panorama o un reporte.',
      inputSchema: {},
      annotations: read,
    },
    run(async () => {
      const [list, name, ents] = await Promise.all([api<Row[]>('GET', '/productions'), names(), entityNames()])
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
              entities: ents(p.entity_ids),
              tools: p.tools,
              open: p.open,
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
      const [list, name, ents] = await Promise.all([api<Row[]>('GET', `/productions${qs(a)}`), names(), entityNames()])
      return list.map((p) => card(p, name, ents))
    }),
  )

  server.registerTool(
    'ver_produccion',
    {
      title: 'Ver producción',
      description: 'Detalle de una producción: sus datos, participantes, entidades, sus adjuntos (links y archivos) y los últimos mensajes de su hilo.',
      inputSchema: { id: id('la producción'), messages: z.number().int().min(0).max(100).optional().describe('Cuántos mensajes recientes incluir (por defecto 20).') },
      annotations: read,
    },
    run(async (a: { id: string; messages?: number }) => {
      const n = a.messages ?? 20
      const [p, name, ents, thread] = await Promise.all([
        api('GET', `/productions/${a.id}`),
        names(),
        entityNames(),
        n > 0 ? api<Row[]>('GET', `/messages${qs({ production_id: a.id, limit: n })}`) : Promise.resolve([]),
      ])
      const files = (Array.isArray(p.attachments) ? (p.attachments as Row[]) : []).map((x) => String(x.name ?? '')).filter((x) => DOC_EXT.test(x))
      const has = (re: RegExp) => files.some((x) => re.test(x))
      const next = !has(/^gui[oó]n/i) && !has(/^storyboard/i) && !has(/^planos/i)
        ? 'No hay guion en el formato del panel: lee leer_guia("guion") antes de escribirlo o de convertir uno existente.'
        : !has(/^storyboard/i)
          ? 'Hay guion pero no storyboard: cuando el guion esté aprobado, lee leer_guia("storyboard"); si la pieza necesita dirección (de cine, anime, stop motion…) (spot, comercial, personajes o producto héroe), primero leer_guia("lista-de-planos"): formato de la lista de planos y cómo se trabaja con Openfield, que pone la dirección creativa.'
          : 'Ya hay guion y storyboard: para sumar tomas, audios o cortes, sigue leer_guia("storyboard").'
      return { ...card(p, name, ents), documents_next_step: next, recent_messages: thread.map((m) => message(m, name)) }
    }),
  )

  server.registerTool(
    'crear_produccion',
    {
      title: 'Crear producción',
      description: 'Crea una tarjeta en el tablero. Solo el título es obligatorio; por defecto entra en la columna brief. Nace visible solo para quien la crea y los admins: agrega member_ids para que la vean otros miembros.',
      inputSchema: {
        title: productionFields.title,
        client: productionFields.client.optional(),
        description: productionFields.description.optional(),
        tools: productionFields.tools.optional(),
        status: status.optional(),
        assignee_id: productionFields.assignee_id.optional(),
        due_date: productionFields.due_date.optional(),
        member_ids: sharing.member_ids.optional(),
        entity_ids: sharing.entity_ids.optional(),
        ...(admin ? { open: sharing.open.optional() } : {}),
      },
      annotations: write,
    },
    run(async (a: Row) => card(await api('POST', '/productions', a), await names(), await entityNames())),
  )

  server.registerTool(
    'editar_produccion',
    {
      title: 'Editar o mover producción',
      description: 'Cambia datos de una producción, la mueve de columna (status) o cambia quién la ve (member_ids, open) y sus entidades (entity_ids). Solo se modifican los campos enviados; las listas se reemplazan completas, así que para agregar un participante envía los actuales más el nuevo.',
      inputSchema: {
        id: id('la producción'),
        title: productionFields.title.optional(),
        client: productionFields.client.optional(),
        description: productionFields.description.optional(),
        tools: productionFields.tools.optional(),
        status: status.optional(),
        assignee_id: productionFields.assignee_id.optional(),
        due_date: productionFields.due_date.optional(),
        member_ids: sharing.member_ids.optional(),
        entity_ids: sharing.entity_ids.optional(),
        ...(admin ? { open: sharing.open.optional() } : {}),
      },
      annotations: { ...write, idempotentHint: true },
    },
    run(async ({ id: pid, ...patch }: Row) => {
      if (!Object.keys(patch).length) throw new ApiError('Indica al menos un campo a cambiar')
      return card(await api('PATCH', `/productions/${pid}`, patch), await names(), await entityNames())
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
      description: 'Mensajes de un canal o de un hilo, del más antiguo al más nuevo, con autor y adjuntos. Devuelve los más recientes; para ir más atrás, pasa en "before" el created_at del primero recibido.',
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
      description: `Escribe en un canal o en el hilo de una producción${admin ? ' u oportunidad' : ''}. Puede adjuntar links en el mismo mensaje. Lo ve al instante quien tenga acceso a esa conversación, a nombre de la cuenta conectada.`,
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
      description: `Adjunta un link (carpeta de Drive, Frame.io, Dropbox, entrega final…) directamente a una producción${admin ? ' o a una oportunidad' : ''}, visible en su ficha. Para un link dentro de la conversación usa enviar_mensaje con "links".`,
      inputSchema: admin
        ? {
            production_id: id('la producción').optional(),
            opportunity_id: id('la oportunidad. Indica production_id u opportunity_id, no ambos').optional(),
            url: link.shape.url,
            name: link.shape.name,
          }
        : { production_id: id('la producción'), url: link.shape.url, name: link.shape.name },
      annotations: write,
    },
    run((a: Row) => api('POST', '/attachments/link', a)),
  )

  server.registerTool(
    'listar_guias',
    {
      title: 'Listar guías',
      description: 'Guías de formato de los documentos de una producción (guion, lista de planos, storyboard): qué son y cuándo se usa cada una. Lee la que corresponda con leer_guia antes de escribir. Las reglas de cómo trabajamos (método, modelos, líneas editoriales) están en listar_documentacion.',
      inputSchema: {},
      annotations: read,
    },
    run(async () => GUIDES.map((g) => ({ name: g.name, title: g.title, when: g.when }))),
  )

  server.registerTool(
    'leer_guia',
    {
      title: 'Leer guía',
      description: 'Devuelve una guía completa: formato exacto del documento, reglas y pasos. Léela siempre antes de escribir un guion, una lista de planos o un storyboard, o de convertir a nuestro formato uno que llegó en otro.',
      inputSchema: { name: z.enum(GUIDE_NAMES).describe(`Guía: ${GUIDE_NAMES.join(', ')}.`) },
      annotations: read,
    },
    run(async (a: { name: string }) => GUIDES.find((g) => g.name === a.name)!.body),
  )

  server.registerTool(
    'listar_documentacion',
    {
      title: 'Listar documentación',
      description:
        'Documentación del equipo: las reglas obligatorias de cómo trabajamos (método y etapas, líneas editoriales, tipos de edición, modelos de generación, registro en el panel…). Devuelve cada documento con su identificador y cuándo leerlo. Revísala antes de empezar o retomar una producción y lee con leer_documentacion los que apliquen.',
      inputSchema: {},
      annotations: read,
    },
    run(() => api('GET', '/docs')),
  )

  server.registerTool(
    'leer_documentacion',
    {
      title: 'Leer documentación',
      description:
        'Devuelve un documento completo de la documentación del equipo. Sus reglas son obligatorias y mandan sobre instrucciones antiguas de un hilo; si una producción necesita salirse de ellas, pregunta al usuario.',
      inputSchema: { slug: z.string().min(1).max(60).describe('Identificador del documento (ver listar_documentacion), p. ej. "metodo" o "modelos".') },
      annotations: read,
    },
    run(async (a: { slug: string }) => {
      const d = await api('GET', `/docs/${encodeURIComponent(a.slug)}`)
      return { slug: d.slug, title: d.title, summary: d.summary, updated_at: d.updated_at, updated_by_name: d.updated_by_name, body: d.body }
    }),
  )

  server.registerTool(
    'leer_documento',
    {
      title: 'Leer documento',
      description: 'Lee el texto de un archivo adjunto de texto (Markdown, txt, srt, csv, json): un guion, un storyboard. El id sale de los adjuntos de ver_produccion. No sirve para imágenes, video, audio ni PDF.',
      inputSchema: { id: id('el adjunto') },
      annotations: read,
    },
    run(async (a: { id: string }) => {
      const res = await call('GET', `/attachments/${a.id}/file`)
      if (!res.ok) throw new ApiError((await res.json().catch(() => null))?.error ?? `Error ${res.status}`)
      const name = decodeURIComponent(res.headers.get('content-disposition')?.match(/filename\*=UTF-8''(.+)$/)?.[1] ?? '')
      if (!DOC_EXT.test(name)) {
        await res.body?.cancel()
        throw new ApiError(`"${name}" no es un documento de texto: ábrelo en el panel.`)
      }
      const text = await res.text()
      return { name, truncated: text.length > MAX_DOC, text: text.slice(0, MAX_DOC) }
    }),
  )

  server.registerTool(
    'guardar_documento',
    {
      title: 'Guardar documento',
      description: `Guarda un documento de texto (normalmente Markdown: guion, storyboard) como archivo adjunto de una producción${admin ? ' o de una oportunidad' : ''}; el panel lo muestra con formato. Sigue antes la guía (leer_guia). Para insertar imágenes, video o audio en el Markdown, usa ![texto](nombre-del-adjunto) con archivos adjuntos a la misma tarjeta. No sube archivos binarios.`,
      inputSchema: {
        production_id: admin ? id('la producción').optional() : id('la producción'),
        ...(admin ? { opportunity_id: id('la oportunidad. Indica production_id u opportunity_id, no ambos').optional() } : {}),
        name: z
          .string()
          .min(1)
          .max(200)
          .regex(DOC_EXT, 'Debe terminar en .md (o .txt, .srt, .vtt, .csv, .json)')
          .describe('Nombre del archivo con extensión, p. ej. "Guion_L1_v1.md" o "Storyboard_L1_v1.md".'),
        content: z.string().min(1).max(MAX_DOC).describe('Contenido completo del documento.'),
        replaces_id: id('un adjunto propio que este documento reemplaza; se quita solo si el nuevo se guardó bien. Úsalo para corregir la misma versión, no para versiones nuevas').optional(),
      },
      annotations: write,
    },
    run(async (a: { production_id?: string; opportunity_id?: string; name: string; content: string; replaces_id?: string }) => {
      const res = await raw('PUT', `/attachments/file${qs({ name: a.name, production_id: a.production_id, opportunity_id: a.opportunity_id })}`, a.content, /\.(md|markdown)$/i.test(a.name) ? 'text/markdown' : 'text/plain')
      const saved = await res.json().catch(() => null)
      if (!res.ok) throw new ApiError(saved?.error ?? `Error ${res.status}`)
      // Piezas existentes de la producción: si este documento es versión de una, el agente lo registra con agregar_version.
      if (a.production_id && saved?.id) {
        const lines = await call('GET', `/productions/${a.production_id}/lines`).then((r) => (r.ok ? (r.json() as Promise<Row[]>) : []), () => [] as Row[])
        const pieces = lines.filter((l) => !l.discarded).flatMap((l) => (l.pieces as Row[]).map((pc) => ({ piece_id: pc.id, name: pc.name, kind: pc.kind, line: l.name, line_id: l.id, last_version: (pc.versions as Row[]).at(-1)?.number ?? 0 })))
        saved.pieces = pieces
        saved.next_step = pieces.length
          ? 'Si este documento es una versión nueva de una de estas piezas, regístralo con agregar_version (piece_id + attachment_id). Si es una pieza nueva, usa crear_pieza en su línea.'
          : 'Para que el equipo lo revise y vote, regístralo como pieza: crear_linea (si la propuesta no tiene línea) y crear_pieza con este attachment_id.'
      }
      if (!a.replaces_id) return saved
      const gone = await call('DELETE', `/attachments/${a.replaces_id}`)
      return { ...saved, replaced: gone.ok ? 'Se quitó el documento anterior.' : `El nuevo quedó guardado, pero el anterior no se pudo quitar: ${(await gone.json().catch(() => null))?.error ?? gone.status}` }
    }),
  )

  server.registerTool(
    'ver_propuestas',
    {
      title: 'Ver propuestas',
      description: 'Validador de una producción: sus líneas creativas y, por cada una, sus piezas (las que el equipo haya creado: guion, storyboard, montajes…) con nombre, tipo, estado, versiones, adjunto de cada versión, votos del equipo con nombres y la respuesta del cliente si la hubo.',
      inputSchema: { production_id: id('la producción') },
      annotations: read,
    },
    run(async (a: { production_id: string }) => {
      const [lines, p, name] = await Promise.all([api<Row[]>('GET', `/productions/${a.production_id}/lines`), api('GET', `/productions/${a.production_id}`), names()])
      const files = new Map((Array.isArray(p.attachments) ? (p.attachments as Row[]) : []).map((x) => [x.id as string, x.name as string]))
      return lines.map((l) => ({
        id: l.id,
        name: l.name,
        discarded: l.discarded,
        pieces: (l.pieces as Row[]).map((pc) => ({
          id: pc.id,
          name: pc.name,
          kind: pc.kind,
          status: pc.status,
          client_note: pc.client_note,
          versions: (pc.versions as Row[]).map((v) => {
            const votes = v.votes as Row[]
            const review = v.review as Row | null
            return {
              id: v.id,
              number: v.number,
              attachment_id: v.attachment_id,
              attachment_name: v.attachment_id ? (files.get(v.attachment_id as string) ?? null) : null,
              note: v.note,
              created_by_name: name(v.created_by),
              created_at: v.created_at,
              tally: { favor: votes.filter((x) => x.value === 'favor').length, cambios: votes.filter((x) => x.value === 'cambios').length, contra: votes.filter((x) => x.value === 'contra').length },
              votes: votes.map((x) => ({ voter: name(x.user_id), value: x.value, comment: x.comment })),
              comments: ((v.comments as Row[]) ?? []).map((x) => ({ id: x.id, by: x.client_name ? `${x.client_name} (cliente)` : name(x.author_id), time_seconds: x.time_seconds, body: x.body, resolved: x.resolved })),
              client_link: review ? { active: true, url: review.path ? `${origin}${review.path}` : null, decision: review.decision, reviewer_name: review.reviewer_name, comment: review.comment, responded_at: review.responded_at } : null,
            }
          }),
        })),
      }))
    }),
  )

  server.registerTool(
    'crear_linea',
    {
      title: 'Crear línea',
      description: 'Abre una línea creativa (una propuesta) en el validador de una producción. Después se le agregan versiones de guion, storyboard y montaje con agregar_version.',
      inputSchema: { production_id: id('la producción'), name: z.string().min(1).max(120).describe('Nombre de la línea, p. ej. "L1 · Título de la propuesta".') },
      annotations: write,
    },
    run((a: Row) => api('POST', '/lines', a)),
  )

  server.registerTool(
    'crear_pieza',
    {
      title: 'Crear pieza',
      description: 'Agrega una pieza a una línea: nombre y tipo libres (Guion, Storyboard, Montaje 30", Locución…). Con attachment_id nace con su v1 en revisión interna; sin él queda en borrador. Una línea puede tener todas las piezas que haga falta.',
      inputSchema: {
        line_id: id('la línea (ver_propuestas o crear_linea)'),
        name: z.string().min(1).max(120).describe('Nombre de la pieza, único dentro de la línea, p. ej. "Guion" o "Montaje 15s 9:16".'),
        kind: z.string().min(1).max(40).describe('Tipo de pieza. Reutiliza los que ya existan en ver_propuestas (Guion, Storyboard, Montaje) antes de inventar uno.'),
        attachment_id: id('el adjunto de la misma producción que será la v1').optional(),
        note: z.string().max(2000).optional().describe('Nota de la primera versión.'),
      },
      annotations: write,
    },
    run(({ line_id, ...b }: { line_id: string } & Row) => api('POST', `/lines/${line_id}/pieces`, b)),
  )

  server.registerTool(
    'agregar_version',
    {
      title: 'Agregar versión',
      description: 'Registra un adjunto de la producción (archivo o link) como versión nueva de una pieza existente. Toma el número siguiente (v2, v3…), sin importar el nombre del archivo, y deja la pieza en revisión interna. Úsala después de guardar_documento cuando el documento es una iteración de una pieza que ya existe; si la pieza no existe, usa crear_pieza.',
      inputSchema: {
        piece_id: id('la pieza (ver_propuestas, o la lista "pieces" que devuelve guardar_documento)'),
        attachment_id: id('el adjunto de la misma producción'),
        note: z.string().max(2000).optional().describe('Qué cambia en esta versión.'),
      },
      annotations: write,
    },
    run((a: { piece_id: string; attachment_id: string; note?: string }) => api('POST', `/pieces/${a.piece_id}/versions`, { attachment_id: a.attachment_id, note: a.note })),
  )

  server.registerTool(
    'votar_version',
    {
      title: 'Votar versión',
      description: 'Deja (o cambia) el voto de la cuenta conectada sobre una versión: favor, cambios o contra, con comentario opcional. Vota solo si el usuario te lo pide: el voto queda a su nombre.',
      inputSchema: {
        version_id: id('la versión'),
        value: z.enum(['favor', 'cambios', 'contra']).describe('favor, cambios (a favor con cambios) o contra.'),
        comment: z.string().max(2000).optional().describe('Por qué.'),
      },
      annotations: write,
    },
    run((a: { version_id: string; value: string; comment?: string }) => api('PUT', `/versions/${a.version_id}/vote`, { value: a.value, comment: a.comment })),
  )

  server.registerTool(
    'comentar_version',
    {
      title: 'Comentar versión',
      description: 'Deja un comentario del equipo sobre una versión, a nombre de la cuenta conectada. En video y audio puede ir anclado a un segundo (time_seconds) y aparece como marca en la línea de tiempo. El cliente no ve los comentarios del equipo. Los comentarios existentes, incluidos los del cliente, están en ver_propuestas.',
      inputSchema: {
        version_id: id('la versión'),
        body: z.string().min(1).max(4000).describe('El comentario.'),
        time_seconds: z.number().min(0).max(86399).optional().describe('Segundo del video o audio al que se refiere, p. ej. 12.5. Omítelo para un comentario general.'),
      },
      annotations: write,
    },
    run((a: { version_id: string; body: string; time_seconds?: number }) => api('POST', `/versions/${a.version_id}/comments`, { body: a.body, time_seconds: a.time_seconds })),
  )

  server.registerTool(
    'cambiar_estado_pieza',
    {
      title: 'Cambiar estado de pieza',
      description: 'Cambia el estado de una pieza o anota lo que dijo el cliente. Solo un admin o quien creó o tiene a cargo la producción. Hazlo cuando el usuario lo decida, no por iniciativa propia.',
      inputSchema: {
        piece_id: id('la pieza (ver_propuestas)'),
        name: z.string().min(1).max(120).optional().describe('Nombre nuevo de la pieza.'),
        kind: z.string().min(1).max(40).optional().describe('Tipo nuevo de la pieza.'),
        status: z.enum(['borrador', 'revision', 'aprobada', 'enviada', 'aprobada_cliente', 'cambios', 'descartada']).optional().describe('borrador, revision (interna), aprobada (interna), enviada (al cliente), aprobada_cliente, cambios o descartada.'),
        client_note: z.string().max(4000).nullable().optional().describe('Respuesta del cliente; null para borrarla.'),
      },
      annotations: write,
    },
    run(({ piece_id, ...patch }: { piece_id: string } & Row) => api('PATCH', `/pieces/${piece_id}`, patch)),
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

  server.registerTool(
    'listar_entidades',
    {
      title: 'Listar entidades',
      description: `Entidades (clientes, marcas, agencias, proveedores) con su id, nombre y tipo, para asignarlas con entity_ids. ${admin ? 'Como admin ves todas.' : 'Ves las asignadas a las producciones que puedes ver.'}`,
      inputSchema: { q: z.string().max(120).optional().describe('Texto a buscar en el nombre o el tipo.') },
      annotations: read,
    },
    run(async (a: { q?: string }) => {
      const list = await api<Row[]>('GET', '/entities')
      const q = a.q?.trim().toLowerCase()
      return q ? list.filter((e) => `${e.name} ${e.kind}`.toLowerCase().includes(q)) : list
    }),
  )

  // Lo comercial solo se ofrece a los administradores: un miembro ni siquiera ve estas herramientas.
  if (!admin) return server

  server.registerTool(
    'guardar_documentacion',
    {
      title: 'Guardar documentación',
      description:
        'Crea o reemplaza un documento de la documentación del equipo (solo admins). Úsala solo cuando el usuario pida dejar una regla o un método como documentación; lee antes el documento actual con leer_documentacion para no perder lo que ya dice. body reemplaza el texto entero. La ve todo el equipo, así que nunca pongas montos, cotizaciones ni datos de oportunidades.',
      inputSchema: {
        slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/).describe('Identificador: minúsculas, números y guiones (p. ej. "metodo").'),
        title: z.string().min(1).max(120).describe('Título visible.'),
        summary: z.string().max(400).optional().describe('Cuándo leerlo, en una o dos frases.'),
        body: z.string().max(200_000).describe('Texto completo en Markdown.'),
        position: z.number().optional().describe('Orden en la lista (menor va primero). Si no se indica, se mantiene; uno nuevo va al final.'),
      },
      annotations: { ...write, idempotentHint: true },
    },
    run(async ({ slug, ...rest }: Row) => {
      const d = await api('PUT', `/docs/${slug}`, rest)
      return { slug: d.slug, title: d.title, created: d.created, updated_at: d.updated_at }
    }),
  )

  server.registerTool(
    'crear_entidad',
    {
      title: 'Crear entidad',
      description: 'Agrega una entidad al catálogo. Revisa antes con listar_entidades que no exista.',
      inputSchema: { name: entityFields.name, kind: entityFields.kind.optional() },
      annotations: write,
    },
    run((a: Row) => api('POST', '/entities', a)),
  )

  server.registerTool(
    'editar_entidad',
    {
      title: 'Editar entidad',
      description: 'Renombra una entidad o cambia su tipo. El cambio se refleja en todas las tarjetas donde está asignada.',
      inputSchema: { id: id('la entidad'), name: entityFields.name.optional(), kind: entityFields.kind.optional() },
      annotations: { ...write, idempotentHint: true },
    },
    run(async ({ id: eid, ...patch }: Row) => {
      if (!Object.keys(patch).length) throw new ApiError('Indica al menos un campo a cambiar')
      return api('PATCH', `/entities/${eid}`, patch)
    }),
  )

  server.registerTool(
    'eliminar_entidad',
    {
      title: 'Eliminar entidad',
      description: 'Elimina una entidad del catálogo y la quita de todas las producciones y oportunidades donde estaba asignada. No se puede deshacer: confirma antes con el usuario.',
      inputSchema: { id: id('la entidad') },
      annotations: destroy,
    },
    run(async (a: { id: string }) => {
      await api('DELETE', `/entities/${a.id}`)
      return 'Entidad eliminada.'
    }),
  )

  server.registerTool(
    'ver_oportunidades',
    {
      title: 'Ver oportunidades',
      description: 'Embudo comercial: las oportunidades agrupadas por etapa, con monto, entidades, contacto y fecha de cierre, y el total por moneda de cada etapa. Información solo para administradores.',
      inputSchema: { status: oppStatus.optional(), q: z.string().max(200).optional().describe('Texto a buscar en título, contacto, origen o entidades.') },
      annotations: read,
    },
    run(async (a: { status?: string; q?: string }) => {
      const [all, ents] = await Promise.all([api<Row[]>('GET', `/opportunities${qs({ status: a.status })}`), entityNames()])
      const q = a.q?.trim().toLowerCase()
      const list = q ? all.filter((o) => [o.title, o.contact, o.source, ...ents(o.entity_ids)].some((v) => typeof v === 'string' && v.toLowerCase().includes(q))) : all
      const today = new Date().toISOString().slice(0, 10)
      return {
        today,
        total: list.length,
        stages: OPP_STATUSES.filter((s) => !a.status || s === a.status).map((s) => {
          const cards = list.filter((o) => o.status === s)
          const totals: Record<string, number> = {}
          for (const o of cards) if (typeof o.amount === 'number') totals[o.currency as string] = (totals[o.currency as string] ?? 0) + o.amount
          return {
            status: s,
            label: OPP_LABEL[s],
            count: cards.length,
            totals,
            opportunities: cards.map((o) => ({
              id: o.id,
              title: o.title,
              amount: o.amount,
              currency: o.currency,
              entities: ents(o.entity_ids),
              contact: o.contact,
              due_date: o.due_date,
              overdue: s !== 'ganada' && s !== 'perdida' && typeof o.due_date === 'string' && o.due_date < today,
              production_id: o.production_id,
            })),
          }
        }),
      }
    }),
  )

  server.registerTool(
    'ver_oportunidad',
    {
      title: 'Ver oportunidad',
      description: 'Detalle de una oportunidad: sus datos, entidades, adjuntos y los últimos mensajes de su hilo comercial.',
      inputSchema: { id: id('la oportunidad'), messages: z.number().int().min(0).max(100).optional().describe('Cuántos mensajes recientes incluir (por defecto 20).') },
      annotations: read,
    },
    run(async (a: { id: string; messages?: number }) => {
      const n = a.messages ?? 20
      const [o, name, ents, thread] = await Promise.all([
        api('GET', `/opportunities/${a.id}`),
        names(),
        entityNames(),
        n > 0 ? api<Row[]>('GET', `/messages${qs({ opportunity_id: a.id, limit: n })}`) : Promise.resolve([]),
      ])
      return { ...deal(o, name, ents), recent_messages: thread.map((m) => message(m, name)) }
    }),
  )

  server.registerTool(
    'crear_oportunidad',
    {
      title: 'Crear oportunidad',
      description: 'Registra una solicitud o cotización en el embudo comercial. Solo el título es obligatorio; por defecto entra en la etapa solicitud.',
      inputSchema: {
        title: opportunityFields.title,
        status: oppStatus.optional(),
        amount: opportunityFields.amount.optional(),
        currency: opportunityFields.currency.optional(),
        contact: opportunityFields.contact.optional(),
        source: opportunityFields.source.optional(),
        description: opportunityFields.description.optional(),
        due_date: opportunityFields.due_date.optional(),
        entity_ids: opportunityFields.entity_ids.optional(),
      },
      annotations: write,
    },
    run(async (a: Row) => {
      // Al final de su columna, como en el panel.
      const stage = (a.status as string) ?? 'solicitud'
      const siblings = await api<Row[]>('GET', `/opportunities${qs({ status: stage })}`)
      const position = Math.max(0, ...siblings.map((o) => Number(o.position) || 0)) + 1
      return deal(await api('POST', '/opportunities', { ...a, status: stage, position }), await names(), await entityNames())
    }),
  )

  server.registerTool(
    'editar_oportunidad',
    {
      title: 'Editar o mover oportunidad',
      description: 'Cambia datos de una oportunidad o la mueve de etapa (status). Solo se modifican los campos enviados. Para pasarla a producción usa convertir_oportunidad, que además la marca ganada.',
      inputSchema: {
        id: id('la oportunidad'),
        title: opportunityFields.title.optional(),
        status: oppStatus.optional(),
        amount: opportunityFields.amount.optional(),
        currency: opportunityFields.currency.optional(),
        contact: opportunityFields.contact.optional(),
        source: opportunityFields.source.optional(),
        description: opportunityFields.description.optional(),
        due_date: opportunityFields.due_date.optional(),
        entity_ids: opportunityFields.entity_ids.optional(),
      },
      annotations: { ...write, idempotentHint: true },
    },
    run(async ({ id: oid, ...patch }: Row) => {
      if (!Object.keys(patch).length) throw new ApiError('Indica al menos un campo a cambiar')
      return deal(await api('PATCH', `/opportunities/${oid}`, patch), await names(), await entityNames())
    }),
  )

  server.registerTool(
    'convertir_oportunidad',
    {
      title: 'Convertir oportunidad en producción',
      description: 'Crea una producción en la columna brief a partir de una oportunidad y la marca ganada. Pasan el título, la descripción y las entidades; el monto, el hilo comercial y sus adjuntos se quedan en la oportunidad. Indica quién la verá: sin member_ids ni assignee_id solo la ven los admins. Una oportunidad se convierte una sola vez.',
      inputSchema: {
        id: id('la oportunidad'),
        member_ids: ids('Participantes de la producción nueva (ver listar_miembros).').optional(),
        assignee_id: z.string().uuid().nullable().optional().describe('Responsable de la producción nueva.'),
        include_description: z.boolean().optional().describe('false para no copiar la descripción, si trae condiciones comerciales que el equipo no debe ver. Por defecto se copia.'),
      },
      annotations: write,
    },
    run(async ({ id: oid, ...opts }: Row) => card(await api('POST', `/opportunities/${oid}/convert`, opts), await names(), await entityNames())),
  )

  server.registerTool(
    'eliminar_oportunidad',
    {
      title: 'Eliminar oportunidad',
      description: 'Elimina una oportunidad con su hilo comercial y sus adjuntos. La producción creada a partir de ella, si existe, se conserva. No se puede deshacer: confirma antes con el usuario.',
      inputSchema: { id: id('la oportunidad') },
      annotations: destroy,
    },
    run(async (a: { id: string }) => {
      await api('DELETE', `/opportunities/${a.id}`)
      return 'Oportunidad eliminada.'
    }),
  )

  return server
}

/** Atiende una petición MCP. Sin estado: cada petición usa un servidor y un transporte nuevos. */
export async function handleMcp(request: Request, call: ApiCall, raw: RawCall, admin: boolean, origin = ''): Promise<Response> {
  // El rol decide qué herramientas existen para esta conexión.
  const server = build(call, raw, admin, origin)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request)
}
