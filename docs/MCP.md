# Servidor MCP del panel

El panel incluye un servidor MCP para que Claude (u otro agente) lea y opere el tablero y el chat. Corre dentro del mismo servicio: no hay nada más que instalar ni desplegar.

- **URL:** `https://tu-dominio.com/mcp`
- **Transporte:** Streamable HTTP, sin estado.
- **Autenticación:** una clave de API del panel en `Authorization: Bearer pp_…` (ver [API.md](API.md#claves)). El agente actúa como la cuenta dueña de la clave; conviene crearle una cuenta propia, por ejemplo «Asistente IA».

## Conectar

**Claude Code**

```bash
claude mcp add --transport http panel-producciones https://tu-dominio.com/mcp --header "Authorization: Bearer pp_..."
```

**Archivo `.mcp.json`** (por proyecto):

```json
{
  "mcpServers": {
    "panel-producciones": {
      "type": "http",
      "url": "https://tu-dominio.com/mcp",
      "headers": { "Authorization": "Bearer ${PANEL_API_KEY}" }
    }
  }
}
```

**Clientes que solo aceptan servidores locales (stdio)**, como Claude Desktop con `claude_desktop_config.json`: usar el puente `mcp-remote`.

```json
{
  "mcpServers": {
    "panel-producciones": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://tu-dominio.com/mcp", "--header", "Authorization: Bearer pp_..."]
    }
  }
}
```

Los conectores personalizados de claude.ai (web) exigen OAuth, que este servidor no implementa; ahí no se puede conectar por ahora.

## Herramientas

| Herramienta | Qué hace |
| --- | --- |
| `ver_tablero` | Todas las producciones por columna, con responsable, fecha y atrasos |
| `buscar_producciones` | Busca por texto, columna o responsable |
| `ver_produccion` | Detalle, adjuntos y últimos mensajes del hilo |
| `crear_produccion` | Crea una tarjeta |
| `editar_produccion` | Cambia datos o la mueve de columna |
| `eliminar_produccion` | Elimina la tarjeta con su hilo y adjuntos |
| `listar_miembros` | Equipo, para asignar responsables |
| `listar_canales` / `crear_canal` | Canales del chat |
| `leer_mensajes` | Lee un canal o el hilo de una producción |
| `enviar_mensaje` | Escribe en un canal o hilo, con links opcionales |
| `eliminar_mensaje` | Borra un mensaje propio |
| `adjuntar_link` | Fija un link en la ficha de una producción |
| `quitar_adjunto` | Quita un adjunto propio |
| `listar_documentacion` / `leer_documentacion` | Documentación del equipo: reglas de cómo trabajamos (método, línea editorial, tipos de edición, modelos) |
| `guardar_documentacion` | Crea o reemplaza un documento de la documentación (solo admins) |
| `listar_guias` / `leer_guia` | Guías de formato: guion, lista de planos y storyboard |
| `leer_documento` | Lee un adjunto de texto (Markdown, txt, srt, csv, json) |
| `guardar_documento` | Guarda un Markdown (guion, storyboard) como adjunto de una producción |
| `ver_propuestas` | Validador de una producción: líneas, piezas, versiones, votos y respuesta del cliente |
| `crear_linea` | Abre una línea creativa (una propuesta) |
| `crear_pieza` | Agrega una pieza a una línea, con nombre y tipo libres |
| `agregar_version` | Registra un adjunto como versión nueva de una pieza existente |
| `comentar_version` | Comentario del equipo sobre una versión, con el segundo del video o audio si aplica |
| `votar_version` | Voto de la cuenta conectada: favor, cambios o contra |
| `cambiar_estado_pieza` | Cambia el estado de una pieza o anota la respuesta del cliente (admin o responsable) |
| `listar_entidades` | Entidades (clientes, marcas, agencias…) que la cuenta puede ver |

`crear_produccion` y `editar_produccion` aceptan `member_ids` (participantes) y `entity_ids` (entidades); las listas se reemplazan completas, y `member_ids` solo lo cambia un admin. Un admin tiene además `open`, para dejar una producción visible para todo el equipo.

### Solo para administradores

Estas herramientas existen únicamente cuando la clave es de un administrador. Con la clave de un miembro no aparecen en la lista, ni tampoco el parámetro `opportunity_id`.

| Herramienta | Qué hace |
| --- | --- |
| `ver_oportunidades` | Embudo comercial por etapa, con totales por moneda y atrasos |
| `ver_oportunidad` | Detalle, adjuntos y últimos mensajes del hilo comercial |
| `crear_oportunidad` | Registra una solicitud o cotización |
| `editar_oportunidad` | Cambia datos o la mueve de etapa |
| `convertir_oportunidad` | Crea la producción en Brief y la marca ganada; el monto y el hilo comercial no se copian |
| `eliminar_oportunidad` | Elimina la oportunidad con su hilo y adjuntos |
| `crear_entidad` / `editar_entidad` / `eliminar_entidad` | Administran el catálogo de entidades |

Con clave de admin, `leer_mensajes`, `enviar_mensaje` y `adjuntar_link` aceptan `opportunity_id` para trabajar en el hilo comercial.

Las que borran están marcadas como destructivas, para que el cliente pida confirmación. El MCP lee y guarda documentos de texto, pero no sube ni descarga archivos binarios (imágenes, video, audio); eso se hace desde el panel o con la API REST.

## Validador: líneas, piezas y versiones

Cada producción tiene **líneas** (propuestas creativas que avanzan en paralelo). Cada línea tiene las **piezas** que haga falta, con nombre y tipo libres: guion, storyboard, montaje 30", montaje 15", locución… Cada pieza guarda **versiones** numeradas, y cada versión apunta a un adjunto de la tarjeta.

- **Votos:** cualquiera que vea la producción vota cada versión: `favor`, `cambios` o `contra`, con comentario.
- **Estados de una pieza:** `borrador`, `revision` (interna), `aprobada` (interna), `enviada` (al cliente), `aprobada_cliente`, `cambios`, `descartada`. Los cambia un admin, o quien creó o tiene a cargo la producción. Una versión nueva devuelve la pieza a `revision`.
- **Comentarios:** cada versión tiene comentarios del equipo y del cliente. En video y audio pueden ir anclados a un segundo y se ven como marcas en la línea de tiempo. El cliente solo ve los suyos.
- **Link para el cliente:** se crea desde el panel, con una o varias piezas y material de apoyo (cualquier adjunto de la tarjeta). El cliente ve la pieza al centro, comenta sobre la línea de tiempo y aprueba o pide cambios por pieza. No hay herramienta MCP para crearlo: un link público lo decide una persona.

- **Versión nueva al subir:** en el panel, al subir un archivo cuyo nombre coincide (total o parcialmente) con una pieza, pregunta si es una versión nueva. Por MCP, `guardar_documento` devuelve las piezas existentes para que el agente decida entre `agregar_version` y `crear_pieza`.

## Documentación del equipo

La sección **Documentación** del panel guarda las reglas que valen para todas las producciones: método de trabajo y etapas, línea editorial, tipos de edición, modelos de generación. Vive en la base de datos (tabla `docs`), no en el repositorio: un admin la escribe desde el panel o con `guardar_documentacion`, y todo el equipo y los agentes la leen. Las instrucciones del MCP piden revisarla con `listar_documentacion` antes de empezar o retomar una producción; sus reglas mandan sobre instrucciones antiguas de un hilo.

Las guías de abajo son otra cosa: definen el **formato** de cada documento de una producción. La documentación dice **cómo trabajamos**.

## Guías: guion y storyboard

Las guías viven en `server/guides/*.md` y se sirven por el MCP, así que todo agente conectado trabaja con el mismo formato sin instalar nada. Cada archivo es una guía: el encabezado (`title`, `when`) es lo que muestra `listar_guias` y el resto es lo que devuelve `leer_guia`. Para agregar una (por ejemplo, entrega), basta con sumar otro `.md` a esa carpeta y desplegar.

`ver_produccion` incluye `documents_next_step`, que dice qué guía toca según los documentos que la tarjeta ya tiene. El recorrido habitual desde que una producción entra a Brief:

1. **Guion** (`leer_guia` → `guion`): escribirlo, o pasar al formato del panel uno que llegó en otro. Se guarda con `guardar_documento` como `Guion_<pieza>_v1.md`.
2. **Lista de planos** (`lista-de-planos`, solo si la pieza necesita dirección, en cualquier estilo): la guía da el formato del documento y los pasos con Openfield, que pone la dirección creativa (skill `storyboard`, con un estilo por look) y genera los frames. Se aprueba antes de generar frames. Se guarda como `Planos_<pieza>_v1.md`.
3. **Storyboard** (`storyboard`): el mismo guion con el still de cada escena en la columna **Imagen**: `![Escena 1](SB_L1_01.png)` seguido del texto que ya estaba.
4. **Escenas y entrega:** en versiones nuevas del mismo archivo se suman tomas (`![Toma 1](T_L1_01.mp4)`), audios (`![VO](VO_L1_01.mp3)`) y cortes.

`![texto](archivo)` busca el adjunto por nombre en la misma tarjeta (gana el más reciente). Un link de Google Drive en ese lugar muestra su miniatura y su reproductor; es el camino para videos de más de 20 MB.

> **Visibilidad.** Las herramientas ven lo mismo que el dueño de la clave: un miembro solo alcanza las producciones que creó, las que tiene a cargo, donde es participante y las abiertas a todo el equipo.

## Skills

En [`skills/`](../skills) hay dos skills para Claude que usan este servidor:

- **`panel-producciones`**: registrar producciones, moverlas de etapa, comentar y adjuntar entregas con buen criterio.
- **`reporte-producciones`**: reporte de estado del tablero (atrasos, revisión, carga por persona) y su publicación en un canal.

Para instalarlas en Claude Code, copiar cada carpeta a `~/.claude/skills/` (todas las sesiones) o a `.claude/skills/` de un proyecto. En la app de Claude, se suben como skill desde Ajustes.
