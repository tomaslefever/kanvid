---
name: reporte-producciones
description: Arma un reporte de estado de las producciones IA del equipo a partir del panel de producciones (servidor MCP panel-producciones). Úsala cuando pidan el estado del tablero, un resumen o reporte diario o semanal, «en qué estamos», qué está atrasado, qué hay en revisión, la carga de cada persona, o que se publique el resumen en un canal del panel. También para preparar una reunión de seguimiento de producción.
---

# Reporte de producciones

Produce un resumen corto y accionable del tablero. El lector quiere saber qué necesita atención, no releer el tablero completo.

## Reunir los datos

1. `ver_tablero`: todas las tarjetas por columna, con responsable, fecha de entrega y la marca `overdue` (atrasada: fecha pasada y aún no entregada). Trae `today` como fecha de referencia.
2. Solo para las tarjetas que lo ameritan (atrasadas, en revisión, o sin movimiento aparente), `ver_produccion` para leer los últimos mensajes del hilo y saber qué las frena. No abras todas: con un tablero grande es lento y no aporta.

Si el pedido acota el alcance (un cliente, una persona, una etapa), filtra con `buscar_producciones` en vez de traer todo.

## Formato

Usa esta estructura, omitiendo las secciones vacías:

```
**Producciones · <fecha>** · <n> activas, <n> entregadas

**Requiere atención**
- <Título> (<cliente>) · atrasada <n> días · <responsable> · <qué la frena, en una frase>

**En revisión**
- <Título> · <responsable> · espera: <qué o a quién>

**En curso**
- Generación: <títulos separados por coma>
- Edición: <títulos>

**Por empezar**
- <Título> · entrega <fecha o «sin fecha»>

**Carga por persona**
- <Nombre>: <n> activas (<n> atrasadas)
```

Reglas:
- «Activas» son las que no están en `entregado`. Las entregadas solo se cuentan; se listan únicamente si pidieron el detalle de lo cerrado.
- «Requiere atención» va primero y lleva la causa. Si el hilo no la explica, dilo («sin novedades en el hilo») en vez de suponerla.
- Marca aparte las tarjetas sin responsable o sin fecha: suelen ser las que se pierden.
- Fechas en formato local corto (12 dic). Los días de atraso se calculan contra `today`.
- Nada de ids ni de JSON en el reporte.

## Publicarlo en el panel

Solo si lo piden. `listar_canales` para ubicar el canal (por defecto `general`) y `enviar_mensaje` con `channel_id`. El chat del panel muestra texto plano: publica una versión sin markdown, con guiones simples, y de no más de unas 15 líneas. Muestra primero el texto al usuario si no dijo explícitamente que se publicara sin revisar.
