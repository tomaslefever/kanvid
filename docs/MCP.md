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

Las tres que borran están marcadas como destructivas, para que el cliente pida confirmación. El MCP no sube ni descarga archivos; eso se hace desde el panel o con la API REST.

> **Visibilidad.** Las herramientas ven lo mismo que el dueño de la clave: un miembro solo alcanza las producciones donde participa. Todavía no hay herramientas MCP para oportunidades, entidades ni participantes; para eso usa la [API REST](API.md).

## Skills

En [`skills/`](../skills) hay dos skills para Claude que usan este servidor:

- **`panel-producciones`**: registrar producciones, moverlas de etapa, comentar y adjuntar entregas con buen criterio.
- **`reporte-producciones`**: reporte de estado del tablero (atrasos, revisión, carga por persona) y su publicación en un canal.

Para instalarlas en Claude Code, copiar cada carpeta a `~/.claude/skills/` (todas las sesiones) o a `.claude/skills/` de un proyecto. En la app de Claude, se suben como skill desde Ajustes.
