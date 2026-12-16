---
name: panel-producciones
description: Opera el panel de producciones IA del equipo (tablero kanban + chat) a través de su servidor MCP. Úsala siempre que pidan registrar, crear o «subir al panel» una producción; moverla de etapa o columna (brief, generación, edición, revisión, entregado); asignarla, cambiarle fecha, cliente o participantes; registrar o mover una oportunidad, solicitud o cotización (solo administradores); dejar un comentario o aviso en su hilo o en un canal; adjuntar el link de una entrega, carpeta de Drive o corte en Frame.io; o consultar en qué va una producción. También al terminar un trabajo de generación o montaje, para dejarlo registrado, aunque no digan «panel» ni «skill».
---

# Panel de producciones

El panel es donde el equipo lleva sus producciones hechas con IA. Cada producción es una tarjeta que avanza por cinco columnas y tiene su propio hilo de chat. Se opera con las herramientas del servidor MCP `panel-producciones`. Si no aparecen, el conector no está configurado: dilo y remite a `docs/MCP.md` del repositorio del panel.

Todo lo que se escribe queda a nombre de la cuenta dueña de la clave y el equipo lo ve al instante. Por eso importa escribir poco y con contenido.

## Columnas

| `status` | Etapa | Cuándo va ahí |
| --- | --- | --- |
| `brief` | Brief | Pedido recibido, aún sin generar |
| `generacion` | Generación IA | Se están generando imágenes, video, voz o música |
| `edicion` | Edición / post | Montaje, color, sonido, subtítulos |
| `revision` | Revisión | Hay un corte esperando comentarios internos o del cliente |
| `entregado` | Entregado | Entregado y aprobado |

## Antes de escribir: encontrar la tarjeta

Los ids son UUID y nunca se inventan.

1. `buscar_producciones` con `q` (parte del título o el cliente). Para un panorama, `ver_tablero`.
2. Si hay varias coincidencias, pregunta cuál; si no hay ninguna, dilo antes de crear una nueva (puede existir con otro nombre).
3. Para asignar a una persona, `listar_miembros` y usa su `id`. El campo `yo` marca la cuenta conectada.
4. Para el cliente, la marca o la agencia, `listar_entidades` y usa su `id` en `entity_ids`.

## Tareas habituales

**Registrar una producción nueva.** `crear_produccion` con `title` y lo que se sepa: `entity_ids` (cliente o marca), `description` (el brief en dos o tres líneas), `tools` (modelos y herramientas, p. ej. «Seedance 2.5, Nano Banana, Resolve»), `assignee_id`, `due_date` (AAAA-MM-DD). No inventes fecha ni responsable: si no los dieron, déjalos vacíos. Por defecto entra en `brief`; si ya se está trabajando, indica el `status` real.

**Quién la ve.** Una producción nueva la ven solo quien la crea y los administradores. Para sumar gente, `member_ids` en `crear_produccion` o `editar_produccion`. La lista se reemplaza completa: para agregar a alguien, lee los `member_ids` actuales con `ver_produccion` y envíalos junto con el nuevo. Los participantes los cambia solo un administrador; `open: true` (todo el equipo) es solo de administradores.

**Avanzar de etapa.** `editar_produccion` con `status`. Después deja una línea en el hilo (`enviar_mensaje` con `production_id`) que explique qué cambió y qué sigue, por ejemplo: «Pasa a revisión: corte v2 de 30" con música nueva. Falta aprobar el cierre.» Mover sin comentar deja al equipo sin contexto.

**Entregar material.** Hay dos lugares para un link:
- `adjuntar_link` lo deja fijo en la ficha de la producción. Úsalo para lo que hay que encontrar después: carpeta del proyecto, master final, guion aprobado.
- `enviar_mensaje` con `links` lo deja dentro de la conversación. Úsalo para versiones intermedias: «corte v2», «opciones de frame».

Pon un `name` que diga qué es («Master 30s 16:9»), no el nombre del sitio.

**Documentación del equipo.** Antes de empezar o retomar una producción, `listar_documentacion` y `leer_documentacion` con lo que aplique (método y etapas, línea editorial, tipos de edición, modelos de generación). Son reglas obligatorias y mandan sobre instrucciones antiguas de un hilo; si la producción necesita salirse de ellas, pregunta.

**Guion y storyboard.** Son archivos Markdown adjuntos a la tarjeta, con formato fijo. Antes de escribir o convertir uno, `listar_guias` y `leer_guia` (`guion`, `lista-de-planos` para el formato de la lista de planos de un spot, cuya dirección creativa se hace con Openfield, `storyboard`); `ver_produccion` dice en `documents_next_step` cuál toca. Se leen con `leer_documento` y se guardan con `guardar_documento`. El storyboard es el guion con `![Escena 1](SB_L1_01.png)` al inicio de la columna Imagen de cada fila; el still debe estar adjunto en la misma tarjeta con ese nombre.

**Propuestas (validador).** Una producción puede llevar varias líneas creativas a la vez; cada línea tiene las piezas que haga falta (guion, storyboard, montajes…), con versiones que el equipo vota. `ver_propuestas` para ver el estado; `crear_linea` para abrir una propuesta; `crear_pieza` para agregarle una pieza. Después de cada `guardar_documento`, mira la lista `pieces` que devuelve: si el documento itera una pieza existente, `agregar_version`; si es nuevo, `crear_pieza`. `votar_version` y `cambiar_estado_pieza` solo cuando el usuario lo pida: el voto queda a su nombre y aprobar o descartar es decisión del equipo. El link público para el cliente se crea desde el panel.

**Archivos pesados.** Lo que supera los 20 MB no se sube al panel: va a Google Drive compartido como «Cualquier persona con el enlace» y se adjunta el link. El panel muestra su miniatura y lo reproduce.

**Consultar en qué va algo.** `ver_produccion` devuelve datos, adjuntos y los últimos mensajes del hilo. Responde con el estado, el responsable, la fecha y lo último que se dijo; no vuelques el JSON.

**Avisos generales.** `listar_canales` y `enviar_mensaje` con `channel_id`. Lo que trata de una sola producción va en su hilo, no en un canal.

## Oportunidades (solo administradores)

Si la cuenta conectada es administradora aparecen además las herramientas comerciales; si no aparecen, la cuenta no tiene acceso y no hay que insistir. Las oportunidades son solicitudes y cotizaciones que el resto del equipo no ve.

| `status` | Etapa |
| --- | --- |
| `solicitud` | Llegó el pedido, aún sin cotizar |
| `cotizacion` | Cotización enviada |
| `negociacion` | En conversación de precio o alcance |
| `ganada` / `perdida` | Cerrada |

- **Registrar:** `crear_oportunidad` con `title` y lo que se sepa: `amount` y `currency`, `contact`, `source`, `due_date` (cierre estimado), `entity_ids`. No inventes montos.
- **Seguir:** `ver_oportunidades` para el embudo, `ver_oportunidad` para el detalle, `editar_oportunidad` para moverla. Deja constancia en su hilo con `enviar_mensaje` y `opportunity_id`.
- **Ganada:** `convertir_oportunidad` crea la producción en Brief y marca la oportunidad como ganada. Pregunta quién la va a ejecutar (`assignee_id`, `member_ids`); sin eso solo la ven los administradores. Si la descripción trae precios o condiciones, usa `include_description: false`.
- **Entidades:** `crear_entidad`, `editar_entidad` y `eliminar_entidad`. Revisa con `listar_entidades` que no exista antes de crear.

Los montos, las cotizaciones y lo dicho en un hilo comercial no se copian nunca al hilo de una producción ni a un canal: ahí los lee todo el equipo.

## Cuidado con lo irreversible

`eliminar_produccion` borra la tarjeta con su hilo y adjuntos; `eliminar_mensaje`, `quitar_adjunto`, `eliminar_oportunidad` y `eliminar_entidad` tampoco se deshacen. Pide confirmación explícita antes, nombrando qué se va a borrar. Si lo que quieren es «cerrar» una producción, lo correcto es moverla a `entregado`, no eliminarla.

## Límites

El MCP guarda y lee documentos de texto, pero no sube imágenes, video ni audio: esos se adjuntan desde el panel web o con la API (`docs/API.md`); desde aquí se enlazan. Tampoco administra el equipo ni las cuentas.
