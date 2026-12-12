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
| `listar_entidades` | Entidades (clientes, marcas, agencias…) que la cuenta puede ver |

`crear_produccion` y `editar_produccion` aceptan `member_ids` (participantes) y `entity_ids` (entidades); las listas se reemplazan completas. Un admin tiene además `open`, para dejar una producción visible para todo el equipo.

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

Las que borran están marcadas como destructivas, para que el cliente pida confirmación. El MCP no sube ni descarga archivos; eso se hace desde el panel o con la API REST.

> **Visibilidad.** Las herramientas ven lo mismo que el dueño de la clave: un miembro solo alcanza las producciones que creó, las que tiene a cargo, donde es participante y las abiertas a todo el equipo.

## Skills

En [`skills/`](../skills) hay dos skills para Claude que usan este servidor:

- **`panel-producciones`**: registrar producciones, moverlas de etapa, comentar y adjuntar entregas con buen criterio.
- **`reporte-producciones`**: reporte de estado del tablero (atrasos, revisión, carga por persona) y su publicación en un canal.

Para instalarlas en Claude Code, copiar cada carpeta a `~/.claude/skills/` (todas las sesiones) o a `.claude/skills/` de un proyecto. En la app de Claude, se suben como skill desde Ajustes.
