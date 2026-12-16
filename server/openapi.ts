// Descripción OpenAPI 3.1 de la API pública (/api/v1). Se sirve en /api/v1/openapi.json
// y es la base para generar clientes o las herramientas de un servidor MCP.

type Schema = Record<string, unknown>

const uuid = { type: 'string', format: 'uuid' }
const stamp = { type: 'string', format: 'date-time' }
const docProps = {
  slug: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,59}$', description: 'Identificador: minúsculas, números y guiones.' },
  title: { type: 'string', maxLength: 120 },
  summary: { type: ['string', 'null'], maxLength: 400, description: 'Cuándo leerlo.' },
  body: { type: 'string', maxLength: 200000, description: 'Texto en Markdown.' },
  position: { type: 'number', description: 'Orden en la lista (menor va primero).' },
}
const nullable = (s: Schema) => ({ ...s, type: [s.type, 'null'] })
const STATUS = {
  type: 'string',
  enum: ['brief', 'generacion', 'edicion', 'revision', 'entregado'],
  description: 'Columna del tablero: brief → generacion → edicion → revision → entregado.',
}

const productionFields: Schema = {
  title: { type: 'string', maxLength: 200 },
  client: nullable({ type: 'string', maxLength: 200 }),
  description: nullable({ type: 'string', maxLength: 8000 }),
  tools: nullable({ type: 'string', maxLength: 300, description: 'Herramientas de IA usadas, texto libre.' }),
  status: STATUS,
  position: { type: 'number', description: 'Orden dentro de la columna (menor = más arriba).' },
  assignee_id: nullable({ ...uuid, description: 'Miembro responsable.' }),
  due_date: nullable({ type: 'string', format: 'date', description: 'Fecha de entrega, AAAA-MM-DD.' }),
  open: { type: 'boolean', description: 'true: la ve todo el equipo. false (por defecto): solo quien la creó, su responsable, los participantes y los admins. Solo un admin puede cambiarlo.' },
  member_ids: { type: 'array', items: uuid, description: 'Participantes: miembros que pueden verla. Solo los cambia un admin.' },
  entity_ids: { type: 'array', items: uuid, description: 'Entidades asignadas (clientes, marcas, agencias…).' },
}

const OPP_STATUS = { type: 'string', enum: ['solicitud', 'cotizacion', 'negociacion', 'ganada', 'perdida'], description: 'Etapa comercial.' }
const opportunityFields = {
  title: { type: 'string', maxLength: 200 },
  status: OPP_STATUS,
  position: { type: 'number', description: 'Orden dentro de la columna.' },
  amount: nullable({ type: 'number', minimum: 0, description: 'Monto cotizado.' }),
  currency: { type: 'string', description: 'Moneda del monto (CLP por defecto).' },
  contact: nullable({ type: 'string', description: 'Persona de contacto.' }),
  source: nullable({ type: 'string', description: 'De dónde llegó.' }),
  description: nullable({ type: 'string' }),
  due_date: nullable({ type: 'string', format: 'date', description: 'Fecha estimada de cierre.' }),
  entity_ids: { type: 'array', items: uuid },
}

const schemas: Record<string, Schema> = {
  Error: { type: 'object', properties: { error: { type: 'string' } }, required: ['error'] },
  Ok: { type: 'object', properties: { ok: { type: 'boolean' } } },
  Member: {
    type: 'object',
    properties: {
      id: uuid,
      full_name: { type: 'string' },
      email: { type: 'string' },
      role: { type: 'string', enum: ['admin', 'member'] },
      active: { type: 'boolean' },
      joined: { type: 'boolean', description: 'Ya definió su clave (aceptó la invitación).' },
      created_at: stamp,
    },
  },
  Production: {
    type: 'object',
    properties: { id: uuid, ...productionFields, created_by: uuid, created_at: stamp },
  },
  ProductionInput: { type: 'object', properties: productionFields },
  Opportunity: {
    type: 'object',
    description: 'Oportunidad comercial. Solo la ven los administradores.',
    properties: { id: uuid, ...opportunityFields, production_id: nullable({ ...uuid, description: 'Producción creada al convertirla.' }), created_by: nullable(uuid), created_at: stamp },
  },
  OpportunityInput: { type: 'object', properties: opportunityFields },
  Entity: {
    type: 'object',
    properties: { id: uuid, name: { type: 'string', maxLength: 120 }, kind: { type: 'string', maxLength: 40, description: 'Tipo libre: Cliente, Marca, Agencia, Proveedor…' }, created_at: stamp },
  },
  Doc: {
    type: 'object',
    properties: {
      id: uuid,
      ...docProps,
      updated_by: nullable(uuid),
      updated_by_name: nullable({ type: 'string' }),
      created_at: stamp,
      updated_at: stamp,
    },
  },
  Attachment: {
    type: 'object',
    properties: {
      id: uuid,
      kind: { type: 'string', enum: ['file', 'link'] },
      name: { type: 'string' },
      url: nullable({ type: 'string', description: 'Solo en links.' }),
      size_bytes: nullable({ type: 'integer', description: 'Solo en archivos.' }),
      mime: nullable({ type: 'string' }),
      width: nullable({ type: 'integer', description: 'Imágenes: ancho en píxeles.' }),
      height: nullable({ type: 'integer', description: 'Imágenes: alto en píxeles.' }),
      production_id: nullable(uuid),
      opportunity_id: nullable(uuid),
      message_id: nullable(uuid),
      created_by: nullable(uuid),
      created_at: stamp,
      download_url: nullable({ type: 'string', description: 'Ruta para descargar el archivo (requiere la misma clave).' }),
    },
  },
  Channel: { type: 'object', properties: { id: uuid, name: { type: 'string' }, created_at: stamp } },
  Message: {
    type: 'object',
    properties: {
      id: uuid,
      channel_id: nullable(uuid),
      production_id: nullable(uuid),
      opportunity_id: nullable(uuid),
      author_id: nullable(uuid),
      body: { type: 'string' },
      created_at: stamp,
      attachments: { type: 'array', items: { $ref: '#/components/schemas/Attachment' } },
    },
  },
  Link: {
    type: 'object',
    required: ['url'],
    properties: { url: { type: 'string', format: 'uri' }, name: { type: 'string', maxLength: 200 } },
  },
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (schema: Schema) => ({ content: { 'application/json': { schema } } })
const list = (name: string) => json({ type: 'array', items: ref(name) })
const qp = (name: string, schema: Schema, description: string, required = false) => ({ name, in: 'query', required, schema, description })
const idParam = { name: 'id', in: 'path', required: true, schema: uuid }
const convParams = [
  qp('channel_id', uuid, 'Canal. Indica channel_id o production_id, no ambos.'),
  qp('production_id', uuid, 'Producción (su hilo).'),
  qp('opportunity_id', uuid, 'Oportunidad (su hilo comercial). Solo admins.'),
]
const targetParams = [
  qp('production_id', uuid, 'Producción a la que pertenece el adjunto.'),
  qp('message_id', uuid, 'Mensaje al que pertenece el adjunto.'),
  qp('opportunity_id', uuid, 'Oportunidad a la que pertenece el adjunto. Solo admins.'),
]

function op(operationId: string, summary: string, ok: Schema, extra: Schema = {}) {
  return {
    operationId,
    summary,
    ...extra,
    responses: {
      200: { description: 'OK', ...ok },
      400: { description: 'Datos inválidos', ...json(ref('Error')) },
      401: { description: 'Falta la clave de API o no es válida', ...json(ref('Error')) },
      403: { description: 'Sin permiso', ...json(ref('Error')) },
      404: { description: 'No existe', ...json(ref('Error')) },
    },
  }
}

export function openapi(origin: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Panel de producciones IA',
      version: '1.0.0',
      description:
        'API del panel: producciones (tarjetas del tablero), oportunidades comerciales, entidades, canales, mensajes y adjuntos. ' +
        'Una clave solo alcanza lo que su dueño ve en el panel: una producción que no puede ver responde 404, y las oportunidades son solo para admins. ' +
        'Cada clave de API actúa como el miembro que la creó. Las fechas van en ISO 8601 (UTC).',
    },
    servers: [{ url: `${origin}/api/v1` }],
    security: [{ apiKey: [] }],
    components: {
      securitySchemes: {
        apiKey: { type: 'http', scheme: 'bearer', description: 'Clave creada en el panel (ícono «Claves de API»). Empieza con pp_.' },
      },
      schemas,
    },
    paths: {
      '/me': { get: op('getMe', 'Miembro dueño de la clave', json(ref('Member'))) },
      '/members': { get: op('listMembers', 'Miembros del equipo', list('Member')) },
      '/productions': {
        get: op('listProductions', 'Producciones que el dueño de la clave puede ver, ordenadas por columna y posición', list('Production'), {
          parameters: [
            qp('status', STATUS, 'Solo las de esta columna.'),
            qp('assignee_id', uuid, 'Solo las de este responsable.'),
            qp('q', { type: 'string' }, 'Texto a buscar en título, cliente o descripción.'),
          ],
        }),
        post: op('createProduction', 'Crear una producción', json(ref('Production')), {
          requestBody: { required: true, ...json({ allOf: [ref('ProductionInput'), { required: ['title'] }] }) },
        }),
      },
      '/productions/{id}': {
        parameters: [idParam],
        get: op(
          'getProduction',
          'Una producción con sus adjuntos',
          json({ allOf: [ref('Production'), { type: 'object', properties: { attachments: { type: 'array', items: ref('Attachment') } } }] }),
        ),
        patch: op('updateProduction', 'Editar una producción o moverla de columna (solo los campos enviados)', json(ref('Production')), {
          requestBody: { required: true, ...json(ref('ProductionInput')) },
        }),
        delete: op('deleteProduction', 'Eliminar una producción con su hilo y sus adjuntos', json(ref('Ok'))),
      },
      '/opportunities': {
        get: op('listOpportunities', 'Oportunidades comerciales (solo admins)', list('Opportunity')),
        post: op('createOpportunity', 'Crear una oportunidad (solo admins)', json(ref('Opportunity')), {
          requestBody: { required: true, ...json({ allOf: [ref('OpportunityInput'), { required: ['title'] }] }) },
        }),
      },
      '/opportunities/{id}': {
        parameters: [idParam],
        get: op('getOpportunity', 'Una oportunidad con sus adjuntos (solo admins)', json(ref('Opportunity'))),
        patch: op('updateOpportunity', 'Editar una oportunidad o moverla de etapa (solo admins)', json(ref('Opportunity')), {
          requestBody: { required: true, ...json(ref('OpportunityInput')) },
        }),
        delete: op('deleteOpportunity', 'Eliminar una oportunidad con su hilo y sus adjuntos (solo admins)', json(ref('Ok'))),
      },
      '/opportunities/{id}/convert': {
        parameters: [idParam],
        post: op(
          'convertOpportunity',
          'Crear una producción en Brief a partir de la oportunidad y marcarla ganada. Copia título, descripción y entidades; el monto, el hilo y los adjuntos comerciales no se copian',
          json(ref('Production')),
          {
            requestBody: {
              ...json({
                type: 'object',
                properties: { member_ids: { type: 'array', items: uuid }, assignee_id: nullable(uuid), include_description: { type: 'boolean' } },
              }),
            },
          },
        ),
      },
      '/entities': {
        get: op('listEntities', 'Entidades. Un admin ve todas; un miembro, las asignadas a producciones que puede ver', list('Entity')),
        post: op('createEntity', 'Crear una entidad (solo admins)', json(ref('Entity')), {
          requestBody: { required: true, ...json({ type: 'object', required: ['name'], properties: { name: { type: 'string' }, kind: { type: 'string' } } }) },
        }),
      },
      '/entities/{id}': {
        parameters: [idParam],
        patch: op('updateEntity', 'Renombrar una entidad o cambiar su tipo (solo admins)', json(ref('Entity')), {
          requestBody: { required: true, ...json({ type: 'object', properties: { name: { type: 'string' }, kind: { type: 'string' } } }) },
        }),
        delete: op('deleteEntity', 'Eliminar una entidad y quitarla de donde esté asignada (solo admins)', json(ref('Ok'))),
      },
      '/docs': {
        get: op('listDocs', 'Documentación del equipo: identificador, título y cuándo leer cada documento', {
          description: 'OK',
          ...json({ type: 'array', items: { type: 'object', properties: { slug: { type: 'string' }, title: { type: 'string' }, summary: nullable({ type: 'string' }), updated_at: { type: 'string' }, updated_by_name: nullable({ type: 'string' }) } } }),
        }),
      },
      '/docs/{slug}': {
        parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
        get: op('getDoc', 'Un documento completo, con su texto en Markdown', json(ref('Doc'))),
        put: op('saveDoc', 'Crear o reemplazar un documento por su identificador (solo admins)', json(ref('Doc')), {
          requestBody: { required: true, ...json({ type: 'object', required: ['title'], properties: docProps }) },
        }),
      },
      '/channels': {
        get: op('listChannels', 'Canales', list('Channel')),
        post: op('createChannel', 'Crear un canal', json(ref('Channel')), {
          requestBody: {
            required: true,
            ...json({
              type: 'object',
              required: ['name'],
              properties: { name: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,39}$', description: 'Minúsculas, números y guiones.' } },
            }),
          },
        }),
      },
      '/channels/{id}': {
        parameters: [idParam],
        patch: op('renameChannel', 'Renombrar un canal (un admin o quien lo creó)', json(ref('Channel')), {
          requestBody: {
            required: true,
            ...json({ type: 'object', required: ['name'], properties: { name: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,39}$' } } }),
          },
        }),
        delete: op('deleteChannel', 'Eliminar un canal con sus mensajes y los archivos adjuntos en ellos (un admin o quien lo creó)', json(ref('Ok'))),
      },
      '/productions/{id}/lines': {
        parameters: [idParam],
        get: op('listLines', 'Validador de una producción: líneas con sus piezas, versiones, votos y links de revisión vigentes', json({ type: 'array', items: { type: 'object' } })),
      },
      '/lines': {
        post: op('createLine', 'Crear una línea creativa en una producción', json({ type: 'object' }), {
          requestBody: { required: true, ...json({ type: 'object', required: ['production_id', 'name'], properties: { production_id: { type: 'string', format: 'uuid' }, name: { type: 'string', maxLength: 120 } } }) },
        }),
      },
      '/lines/{id}': {
        parameters: [idParam],
        patch: op('updateLine', 'Renombrar una línea o descartarla (descartar: admin o responsable)', json({ type: 'object' }), {
          requestBody: { required: true, ...json({ type: 'object', properties: { name: { type: 'string' }, discarded: { type: 'boolean' }, position: { type: 'number' } } }) },
        }),
        delete: op('deleteLine', 'Eliminar una línea con sus piezas, versiones y votos (admin o responsable)', json(ref('Ok'))),
      },
      '/lines/{id}/pieces': {
        parameters: [idParam],
        post: op('createPiece', 'Agregar una pieza a la línea, con nombre y tipo libres; con adjunto nace con su v1', json({ type: 'object' }), {
          requestBody: {
            required: true,
            ...json({
              type: 'object',
              required: ['name', 'kind'],
              properties: { name: { type: 'string', maxLength: 120 }, kind: { type: 'string', maxLength: 40 }, attachment_id: { type: 'string', format: 'uuid' }, note: { type: 'string', maxLength: 2000 } },
            }),
          },
        }),
      },
      '/pieces/{id}/versions': {
        parameters: [idParam],
        post: op('addVersion', 'Nueva versión de una pieza, a partir de un adjunto de la misma producción; toma el número siguiente', json({ type: 'object' }), {
          requestBody: { required: true, ...json({ type: 'object', required: ['attachment_id'], properties: { attachment_id: { type: 'string', format: 'uuid' }, note: { type: 'string', maxLength: 2000 } } }) },
        }),
      },
      '/versions/{id}': {
        parameters: [idParam],
        delete: op('deleteVersion', 'Quitar una versión (quien la subió, un admin o el responsable)', json(ref('Ok'))),
      },
      '/versions/{id}/vote': {
        parameters: [idParam],
        put: op('voteVersion', 'Dejar o cambiar el voto propio sobre una versión', json({ type: 'object' }), {
          requestBody: { required: true, ...json({ type: 'object', required: ['value'], properties: { value: { type: 'string', enum: ['favor', 'cambios', 'contra'] }, comment: { type: 'string', maxLength: 2000 } } }) },
        }),
        delete: op('unvoteVersion', 'Retirar el voto propio', json(ref('Ok'))),
      },
      '/pieces/{id}': {
        parameters: [idParam],
        delete: op('deletePiece', 'Eliminar una pieza con sus versiones y votos (admin o responsable)', json(ref('Ok'))),
        patch: op('updatePiece', 'Renombrar una pieza o cambiar su tipo; estado, nota del cliente y línea solo admin o responsable', json({ type: 'object' }), {
          requestBody: {
            required: true,
            ...json({
              type: 'object',
              properties: { name: { type: 'string', maxLength: 120 }, kind: { type: 'string', maxLength: 40 }, line_id: { type: 'string', format: 'uuid' }, status: { type: 'string', enum: ['borrador', 'revision', 'aprobada', 'enviada', 'aprobada_cliente', 'cambios', 'descartada'] }, client_note: { type: ['string', 'null'], maxLength: 4000 } },
            }),
          },
        }),
      },
      '/versions/{id}/review-link': {
        parameters: [idParam],
        post: op('createReviewLink', 'Crear un link público nuevo para que el cliente revise una versión sin cuenta; desactiva los anteriores que solo llevaban esa versión (admin o responsable)', json({ type: 'object' })),
      },
      '/review-links': {
        post: op('createReviewPackage', 'Crear un link público con varias piezas (una versión de cada una) y adjuntos de apoyo, o solo con adjuntos (admin o responsable)', json({ type: 'object' }), {
          requestBody: {
            required: true,
            ...json({
              type: 'object',
              required: ['production_id'],
              properties: {
                production_id: { type: 'string', format: 'uuid' },
                version_ids: { type: 'array', maxItems: 20, items: { type: 'string', format: 'uuid' } },
                attachment_ids: { type: 'array', maxItems: 30, items: { type: 'string', format: 'uuid' } },
              },
            }),
          },
        }),
      },
      '/versions/{id}/share': {
        parameters: [idParam],
        post: op('shareVersion', 'Compartir una versión: entrega el link vigente que lleva solo esa versión o crea uno (admin o responsable)', json({ type: 'object' })),
      },
      '/attachments/{id}/share': {
        parameters: [idParam],
        post: op('shareAttachment', 'Compartir un adjunto: si es la última versión de una pieza comparte esa versión; si no, solo el archivo. Reusa el link vigente o crea uno (admin o responsable)', json({ type: 'object' })),
      },
      '/productions/{id}/review-links': {
        parameters: [idParam],
        get: op('listReviewLinks', 'Links de revisión vigentes de una producción, con sus piezas, material de apoyo, respuestas y su dirección (path) para quien la administra', json({ type: 'array', items: { type: 'object' } })),
      },
      '/versions/{id}/comments': {
        parameters: [idParam],
        post: op('addComment', 'Comentar una versión, con el segundo del video o audio si aplica', json({ type: 'object' }), {
          requestBody: { required: true, ...json({ type: 'object', required: ['body'], properties: { body: { type: 'string', maxLength: 4000 }, time_seconds: { type: 'number', minimum: 0 } } }) },
        }),
      },
      '/comments/{id}': {
        parameters: [idParam],
        patch: op('resolveComment', 'Marcar un comentario como resuelto o pendiente', json(ref('Ok')), {
          requestBody: { required: true, ...json({ type: 'object', required: ['resolved'], properties: { resolved: { type: 'boolean' } } }) },
        }),
        delete: op('deleteComment', 'Borrar un comentario (su autor, un admin o el responsable)', json(ref('Ok'))),
      },
      '/review-links/{id}': {
        parameters: [idParam],
        delete: op('revokeReviewLink', 'Desactivar un link de revisión (admin o responsable)', json(ref('Ok'))),
      },
      '/messages': {
        get: op('listMessages', 'Mensajes de un canal o del hilo de una producción, del más antiguo al más nuevo', list('Message'), {
          parameters: [
            ...convParams,
            qp('limit', { type: 'integer', minimum: 1, maximum: 500, default: 100 }, 'Cuántos mensajes (los más recientes).'),
            qp('before', stamp, 'Solo mensajes anteriores a esta fecha; sirve para paginar hacia atrás.'),
          ],
        }),
        post: op('sendMessage', 'Enviar un mensaje a un canal o al hilo de una producción', json(ref('Message')), {
          requestBody: {
            required: true,
            ...json({
              type: 'object',
              description: 'Indica channel_id o production_id, no ambos.',
              properties: {
                channel_id: uuid,
                production_id: uuid,
                body: { type: 'string', maxLength: 8000 },
                links: { type: 'array', maxItems: 10, items: ref('Link'), description: 'Links a adjuntar al mensaje.' },
              },
            }),
          },
        }),
      },
      '/messages/{id}': {
        parameters: [idParam],
        delete: op('deleteMessage', 'Eliminar un mensaje propio (un admin puede eliminar cualquiera)', json(ref('Ok'))),
      },
      '/attachments': {
        get: op('listAttachments', 'Adjuntos de una producción o de un mensaje', list('Attachment'), { parameters: targetParams }),
      },
      '/attachments/link': {
        post: op('addLink', 'Adjuntar un link (Drive, Dropbox, Frame.io…) a una producción o a un mensaje', json(ref('Attachment')), {
          requestBody: {
            required: true,
            ...json({
              type: 'object',
              required: ['url'],
              properties: { url: { type: 'string', format: 'uri' }, name: { type: 'string', maxLength: 200 }, production_id: uuid, message_id: uuid },
            }),
          },
        }),
      },
      '/attachments/file': {
        put: op('uploadFile', 'Subir un archivo de hasta 20 MB; el cuerpo de la petición es el archivo. Los PNG y JPG se guardan como WebP (calidad 82, misma resolución): la respuesta trae el nombre final, con extensión .webp, y el tamaño en píxeles', json(ref('Attachment')), {
          parameters: [qp('name', { type: 'string', maxLength: 255 }, 'Nombre del archivo.', true), ...targetParams],
          requestBody: {
            required: true,
            description: 'Bytes del archivo. Content-Type: su tipo MIME.',
            content: { '*/*': { schema: { type: 'string', format: 'binary' } } },
          },
        }),
      },
      '/attachments/{id}/file': {
        parameters: [idParam],
        get: op('downloadFile', 'Descargar un archivo adjunto', { content: { '*/*': { schema: { type: 'string', format: 'binary' } } } }),
      },
      '/attachments/{id}': {
        parameters: [idParam],
        delete: op('deleteAttachment', 'Quitar un adjunto propio (un admin puede quitar cualquiera)', json(ref('Ok'))),
      },
    },
  }
}
