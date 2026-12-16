---
title: Storyboard
when: El guion está aprobado y hay que mostrar cómo se ve cada escena, o ya hay stills (o tomas, o audios) generados y hay que ponerlos sobre el guion.
---

# Guía: storyboard

El storyboard **es el guion con las imágenes puestas**: el mismo Markdown, con el still de cada escena insertado en la columna **Imagen**, encima del texto que ya estaba. No se redacta de nuevo ni se cambia la tabla.

Si la pieza necesita dirección, sea de cine, anime o stop motion (un spot, un comercial, una pieza con personajes o producto héroe), antes de generar stills va la guía `lista-de-planos`: el guion se baja a una lista de planos que se aprueba primero. La dirección creativa y los frames se hacen en Openfield; esa guía da el formato. En ese caso el storyboard se arma igual que aquí, pero sobre la lista de planos: el still de cada plano va en su columna **Acción** y se llama `SB_<pieza>_<escena>-<plano>.png`.

## Cómo se insertan los medios

El panel reemplaza `![texto](archivo)` por el adjunto **de la misma tarjeta** que se llame así:

| Se escribe | Se ve |
|---|---|
| `![Escena 1](SB_L1_01.png)` | La imagen |
| `![Toma 1](T_L1_01.mp4)` | Un reproductor de video |
| `![VO escena 1](VO_L1_01.mp3)` | Un mini reproductor de audio con línea de tiempo |
| `![Corte v1](https://drive.google.com/file/d/<id>/view)` | Miniatura y reproductor de Google Drive |

- El nombre debe coincidir con el del adjunto (no importan las mayúsculas). Si tiene espacios, enciérralo así: `![Escena 1](<SB L1 01.png>)`.
- Si hay dos adjuntos con el mismo nombre, se usa el más reciente: subir de nuevo `SB_L1_01.png` actualiza el storyboard sin tocar el Markdown.
- Los PNG y JPG se guardan como WebP al subirlos (`SB_L1_01.png` queda como `SB_L1_01.webp`). El Markdown puede seguir nombrándolos `.png`: `foto.png`, `foto.jpg` y `foto.webp` cuentan como el mismo archivo.
- Un archivo que no esté adjunto en la tarjeta aparece como «no está entre los adjuntos». Las imágenes de otros sitios no se cargan: quedan como link.
- Para partir el texto de una celda en líneas usa `<br>` (por ejemplo `**1.3**<br>0:01–0:02<br>0,5"<br>PP`). Es el único HTML que el panel interpreta.
- Archivos de más de 20 MB no caben en el panel: van a Google Drive, compartidos como «Cualquier persona con el enlace», y se inserta su link.

## Pasos

1. `ver_produccion` y `leer_documento` del guion vigente.
2. Genera (o recibe) un still por fila de la tabla. Nombres: `SB_<pieza>_<nn>.png`, con `nn` según el orden de las filas (`SB_L1_01.png`, `SB_L1_02.png`…).
3. Sube los stills a la tarjeta. Este servidor MCP no sube archivos binarios: se arrastran a la tarjeta en el panel, o se suben con la API (`PUT /api/v1/attachments/file?name=SB_L1_01.png&production_id=<id>`, con el archivo como cuerpo; ver `docs/API.md`).
4. Copia el guion y antepone el still al texto de la columna **Imagen** de cada fila, sin borrar el texto:

```markdown
| Tiempo | Imagen | Locución / sonido |
|---|---|---|
| 0:00–0:10 | ![Escena 1](SB_L1_01.png) Plano general del producto sobre la mesa, luz de mañana. | *(Ambiente de cocina.)* **VO:** «Texto de la locución.» |
```

5. Cambia la línea de versión del encabezado a `**Storyboard v1 · <fecha> · …**` y guárdalo con `guardar_documento` como `Storyboard_<pieza>_v<n>.md`. El guion queda adjunto tal cual.
6. Regístralo en el validador: en la misma línea del guion, `crear_pieza` con `kind: Storyboard` y el id del adjunto guardado; si la pieza ya existe, `agregar_version` con su `piece_id`.
7. Avisa en el hilo qué escenas tienen still y cuáles faltan.

## Después: escenas y entrega

El mismo archivo sigue creciendo, en versiones nuevas:

- **Locución y música:** el audio de cada escena va en la columna **Locución / sonido**, antes del texto: `![VO escena 1](VO_L1_01.mp3) **VO:** «…»`.
- **Tomas generadas:** cuando una escena ya tiene video, agrégalo en **Imagen** después del still: `![Escena 1](SB_L1_01.png) ![Toma 1](T_L1_01.mp4) Texto…`.
- **Cortes y entrega:** cada corte se adjunta a la tarjeta (video, o link de Drive si pesa más de 20 MB) y se registra en su línea con `crear_pieza` (`kind: Montaje`, un nombre por corte: «Montaje 30"», «Montaje 15" 9:16») o, si es una iteración, con `agregar_version`.

Una escena sin still se deja con su texto: no pongas referencias a archivos que todavía no existen.
