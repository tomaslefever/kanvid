// Descripción OpenAPI 3.1 de la API pública (/api/v1). Se sirve en /api/v1/openapi.json
// y es la base para generar clientes o las herramientas de un servidor MCP.

type Schema = Record<string, unknown>

const uuid = { type: 'string', format: 'uuid' }
const stamp = { type: 'string', format: 'date-time' }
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
  Attachment: {
    type: 'object',
    properties: {
      id: uuid,
      kind: { type: 'string', enum: ['file', 'link'] },
      name: { type: 'string' },
      url: nullable({ type: 'string', description: 'Solo en links.' }),
      size_bytes: nullable({ type: 'integer', description: 'Solo en archivos.' }),
      mime: nullable({ type: 'string' }),
      production_id: nullable(uuid),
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
]
const targetParams = [
  qp('production_id', uuid, 'Producción a la que pertenece el adjunto.'),
  qp('message_id', uuid, 'Mensaje al que pertenece el adjunto.'),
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
        'API del panel: producciones (tarjetas del tablero), canales, mensajes y adjuntos. ' +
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
        get: op('listProductions', 'Producciones, ordenadas por columna y posición', list('Production'), {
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
        put: op('uploadFile', 'Subir un archivo de hasta 20 MB; el cuerpo de la petición es el archivo', json(ref('Attachment')), {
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
