---
title: Guion
when: La producción está en Brief y aún no tiene un guion en el formato del panel, o llegó un guion en otro formato (Word, PDF, texto en el hilo) y hay que pasarlo al nuestro.
---

# Guía: guion

El guion es un archivo Markdown adjunto a la tarjeta de la producción. El panel lo muestra con formato, y el storyboard se construye después sobre ese mismo archivo, así que la estructura no es opcional.

## Antes de escribir

1. `ver_produccion` para leer el brief, las entidades (cliente, marca) y los adjuntos.
2. Si ya hay un guion adjunto (`.md`, o un link o archivo en otro formato), no lo reescribas: **pásalo a este formato** conservando el texto aprobado. Un `.md` o `.txt` se lee con `leer_documento`; lo que no se pueda leer desde aquí, pídeselo al usuario.
3. Si falta algo para escribir (duración, piezas, tono, llamado a la acción), pregunta antes. No inventes datos del cliente.

## Formato

Un archivo por pieza o por línea creativa. Nombre: `Guion_<pieza>_v<n>.md` (por ejemplo `Guion_Spot30_v1.md`).

```markdown
# <Proyecto> — <Pieza o línea> — «<Título>»

**Guion v1 · <fecha> · <tipo de pieza> · <duración> (<cortes>)**
Cliente: <cliente> · <marca o lugar>

**<Enfoque en una línea: género, recurso principal.>**

**Concepto.** <La idea en dos o tres frases.>

**Tono.** <Cómo se siente; voz sugerida.>

**Música.** <Instrumentación y arco.>

| Tiempo | Imagen | Locución / sonido |
|---|---|---|
| 0:00–0:10 | <Qué se ve: plano, sujeto, acción, luz.> | *(Ambiente o música.)* **VO:** «Texto de la locución.» |
| 0:10–0:25 | … | **VO:** «…» |
| 1:52–2:00 | Cierre gráfico. | **VO:** «…» **Súper:** *Texto en pantalla.* |

**Por qué funciona.** <Argumento.> **Riesgo:** <el principal y cómo se cubre>.
```

Reglas de la tabla:

- **Una fila por escena o bloque**, con rango de tiempo `m:ss–m:ss` continuo (el fin de una fila es el inicio de la siguiente) y que sume la duración declarada.
- **Imagen:** solo lo que se ve. Indica si es rodaje real, archivo o generado con IA cuando importe para producir.
- **Locución / sonido:** la locución va entre comillas angulares tras `**VO:**`; diálogos como `**NOMBRE:**`; ambiente y música entre `*( )*`; textos en pantalla tras `**Súper:**`.
- Sin saltos de línea dentro de una celda: escribe frases seguidas.
- Las tres columnas se llaman exactamente así. El storyboard depende de la columna **Imagen**.

## Guardar

`guardar_documento` con `production_id`, el nombre y el Markdown completo. Si es una versión nueva de un guion que ya está adjunto, sube `v<n+1>` y deja el anterior (es el historial); reemplaza con `replaces_id` solo para corregir errores de la misma versión.

Luego regístralo en el validador para que el equipo lo vote: `ver_propuestas` para ver las líneas de la producción, `crear_linea` si esta propuesta aún no tiene la suya (una línea por propuesta creativa: «L1 · Título»), y `crear_pieza` con `kind: Guion` y el id del adjunto recién guardado. Si el guion de esa línea ya existe como pieza, es una iteración: `agregar_version` con su `piece_id`. Si te piden varias propuestas para un mismo objetivo, cada una va en su línea, con su propio archivo.

Después deja una línea en el hilo con `enviar_mensaje`: qué se subió y qué falta aprobar. Con el guion aprobado, sigue la guía `storyboard`; si la pieza necesita dirección (de cine, anime, stop motion…) (planos, look, referencias), primero `lista-de-planos`.
