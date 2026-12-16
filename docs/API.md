# API del panel (v1)

API REST para leer y escribir en el panel desde fuera: un servidor MCP, un agente, un script o una automatización.

- **Base:** `https://tu-dominio.com/api/v1`
- **Referencia completa (OpenAPI 3.1):** `GET /api/v1/openapi.json` (pública, sin clave). Cada operación tiene un `operationId` pensado para usarse como nombre de herramienta.
- **Formato:** JSON. Fechas en ISO 8601 (UTC). Los errores vienen como `{ "error": "mensaje" }` con el código HTTP que corresponde.

## Claves

1. En el panel, abajo a la izquierda, ícono de enchufe: **Claves de API**.
2. Ponle un nombre y **Crear clave**. La clave (empieza con `pp_`) se muestra una sola vez.
3. Envíala en cada petición: `Authorization: Bearer pp_…`

Cada clave actúa como el miembro que la creó: los mensajes y producciones quedan a su nombre y tiene sus mismos permisos sobre el contenido. Una clave **no** puede administrar el equipo, crear otras claves ni cambiar la clave de acceso de la cuenta. Deja de funcionar si se revoca o si se desactiva la cuenta. Conviene crear una cuenta propia para el agente (por ejemplo «Asistente IA») para distinguir en el chat lo que escribió.

## Operaciones

| Operación | Método y ruta | Para qué |
| --- | --- | --- |
| `getMe` | `GET /me` | Quién es el dueño de la clave |
| `listMembers` | `GET /members` | Equipo (para resolver nombres ↔ ids) |
| `listProductions` | `GET /productions?status=&assignee_id=&q=` | Tablero, con filtros opcionales |
| `getProduction` | `GET /productions/{id}` | Una producción con sus adjuntos |
| `createProduction` | `POST /productions` | Crear tarjeta (`title` obligatorio) |
| `updateProduction` | `PATCH /productions/{id}` | Editar o mover de columna |
| `deleteProduction` | `DELETE /productions/{id}` | Eliminar con su hilo y adjuntos |
| `listOpportunities` | `GET /opportunities` | Oportunidades comerciales (solo admins) |
| `getOpportunity` | `GET /opportunities/{id}` | Una oportunidad con sus adjuntos (solo admins) |
| `createOpportunity` | `POST /opportunities` | Crear oportunidad (solo admins) |
| `updateOpportunity` | `PATCH /opportunities/{id}` | Editar o mover de etapa (solo admins) |
| `deleteOpportunity` | `DELETE /opportunities/{id}` | Eliminar con su hilo y adjuntos (solo admins) |
| `convertOpportunity` | `POST /opportunities/{id}/convert` | Crear la producción y marcarla ganada (solo admins) |
| `listEntities` | `GET /entities` | Entidades (clientes, marcas, agencias…) |
| `createEntity` | `POST /entities` | Crear entidad (solo admins) |
| `updateEntity` | `PATCH /entities/{id}` | Renombrar o cambiar tipo (solo admins) |
| `deleteEntity` | `DELETE /entities/{id}` | Eliminar (solo admins) |
| `listDocs` | `GET /docs` | Documentación del equipo: identificador, título y cuándo leer cada documento |
| `getDoc` | `GET /docs/{slug}` | Un documento completo (Markdown en `body`) |
| `saveDoc` | `PUT /docs/{slug}` | Crear o reemplazar un documento (solo admins) |
| `listChannels` | `GET /channels` | Canales |
| `createChannel` | `POST /channels` | Crear canal |
| `renameChannel` | `PATCH /channels/{id}` | Renombrar un canal (admin o quien lo creó) |
| `deleteChannel` | `DELETE /channels/{id}` | Eliminar un canal con sus mensajes y archivos (admin o quien lo creó) |
| `listLines` | `GET /productions/{id}/lines` | Validador: líneas con piezas, versiones, votos y links vigentes |
| `createLine` | `POST /lines` | Crear una línea creativa |
| `updateLine` / `deleteLine` | `PATCH` / `DELETE /lines/{id}` | Renombrar, descartar o eliminar |
| `createPiece` | `POST /lines/{id}/pieces` | Pieza nueva en la línea (`name`, `kind`, `attachment_id` opcional) |
| `addVersion` | `POST /pieces/{id}/versions` | Nueva versión de una pieza (`attachment_id`) |
| `deleteVersion` | `DELETE /versions/{id}` | Quitar una versión |
| `voteVersion` / `unvoteVersion` | `PUT` / `DELETE /versions/{id}/vote` | Voto propio: `favor`, `cambios`, `contra` |
| `updatePiece` / `deletePiece` | `PATCH` / `DELETE /pieces/{id}` | Nombre, tipo, línea, estado y nota del cliente; o eliminarla |
| `createReviewLink` | `POST /versions/{id}/review-link` | Link público de revisión (se entrega una sola vez) |
| `createReviewPackage` | `POST /review-links` | Link con varias piezas y material de apoyo |
| `listReviewLinks` | `GET /productions/{id}/review-links` | Links vigentes con sus respuestas |
| `addComment` | `POST /versions/{id}/comments` | Comentario, con `time_seconds` opcional |
| `resolveComment` / `deleteComment` | `PATCH` / `DELETE /comments/{id}` | Resolver o borrar un comentario |
| `revokeReviewLink` | `DELETE /review-links/{id}` | Desactivar un link |
| `listMessages` | `GET /messages?channel_id=` o `?production_id=` | Leer un canal o un hilo (`limit`, `before`) |
| `sendMessage` | `POST /messages` | Escribir; acepta `links` para adjuntar |
| `deleteMessage` | `DELETE /messages/{id}` | Borrar un mensaje propio |
| `listAttachments` | `GET /attachments?production_id=` o `?message_id=` | Adjuntos |
| `addLink` | `POST /attachments/link` | Adjuntar un link |
| `uploadFile` | `PUT /attachments/file?name=&production_id=` | Subir archivo (≤ 20 MB). Los PNG y JPG se guardan como WebP: la respuesta trae el nombre final (`foto.png` → `foto.webp`), `width` y `height` |
| `downloadFile` | `GET /attachments/{id}/file` | Descargar archivo |
| `deleteAttachment` | `DELETE /attachments/{id}` | Quitar un adjunto propio |

Estados de una producción (columnas del tablero), en orden: `brief`, `generacion`, `edicion`, `revision`, `entregado`.

Etapas de una oportunidad: `solicitud`, `cotizacion`, `negociacion`, `ganada`, `perdida`.

### Qué alcanza una clave

Una clave ve lo mismo que su dueño en el panel:

- **Producciones.** Un admin ve todas. Un miembro ve las abiertas (`open: true`), las que creó, las que tiene a cargo y aquellas donde es participante (`member_ids`). El resto responde `404`, igual que sus mensajes y adjuntos.
- **Oportunidades.** Solo admins; para los demás responden `403`. Sus mensajes y adjuntos (`opportunity_id`) responden `404`.
- **Entidades.** Un admin ve todas; un miembro, solo las asignadas a producciones que puede ver.
- **Documentación.** La lee todo el equipo; solo un admin la escribe (`403` para los demás).

Una producción nueva nace cerrada (`open: false`). Solo un admin puede abrirla a todo el equipo; los participantes los cambia solo un admin.

## Ejemplos

```bash
export PANEL=https://tu-dominio.com/api/v1
export KEY=pp_...

# Qué hay en revisión
curl -H "Authorization: Bearer $KEY" "$PANEL/productions?status=revision"

# Crear una producción
curl -X POST "$PANEL/productions" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"title":"Spot verano 30s","client":"Acme","tools":"Seedance, Nano Banana","due_date":"2027-01-15"}'

# Moverla de columna
curl -X PATCH "$PANEL/productions/<id>" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"status":"edicion"}'

# Avisar en su hilo, con un link
curl -X POST "$PANEL/messages" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"production_id":"<id>","body":"Corte v2 listo","links":[{"url":"https://frame.io/v/123","name":"Corte v2"}]}'

# Subir un archivo a la producción (el cuerpo es el archivo)
curl -X PUT "$PANEL/attachments/file?name=guion.pdf&production_id=<id>" \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/pdf" --data-binary @guion.pdf
```

## Notas para construir un MCP

El panel ya trae uno en `/mcp` (ver [MCP.md](MCP.md)). Si se quiere hacer otro sobre esta API:

- Una herramienta por `operationId`; las descripciones y esquemas de `openapi.json` sirven tal cual como entrada de cada herramienta.
- Configuración mínima del servidor MCP: `PANEL_URL` y `PANEL_API_KEY`.
- Los ids son UUID. Para que el agente trabaje con nombres («la producción de Acme», «asígnasela a Camila») conviene que primero llame a `listProductions` (con `q`) y `listMembers`.
- `listMessages` devuelve los más recientes en orden cronológico; para ir más atrás, pasar en `before` el `created_at` del primer mensaje recibido.
- Un Markdown adjunto puede insertar otros adjuntos de la misma producción con `![texto](nombre-del-archivo)`: imagen, video o audio. Para un storyboard se suben los stills con `uploadFile` y después el `.md` que los nombra. Formato completo: `leer_guia` del MCP o `server/guides/`.
- `download_url` de un adjunto es una ruta relativa al dominio y exige la misma clave.
- No hay límite de peticiones propio de la API. El tiempo real (SSE) no está expuesto: para detectar cambios hay que volver a consultar.
