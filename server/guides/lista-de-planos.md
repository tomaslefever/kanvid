---
title: Lista de planos (storyboard dirigido)
when: El guion está aprobado y la pieza necesita dirección antes de generar (spot, comercial, cortometraje, pieza animada, con personajes o producto héroe), en cualquier estilo: cinematográfico, anime, stop motion… Esta guía da el formato de los documentos y cómo se trabaja con Openfield; la dirección creativa la pone Openfield.
---

# Guía: lista de planos

Entre el guion y la generación va una **lista de planos** que el equipo y el cliente aprueban, y después un **frame por plano**. Aquí se reparten así las tareas:

- **Openfield dirige**: idea narrativa, motivos visuales, look, lentes, emulación de cámara, ángulos, riesgo de cada plano, prompts y generación de los frames. Su método está en su skill `storyboard`, que tiene un estilo por cada look (`cinematic` y los que se vayan sumando), y en su biblioteca de prompts.
- **El panel guarda y valida**: esta guía solo dice en qué formato quedan los documentos, cómo se llaman los archivos y cómo se registran para aprobarlos.

No inventes aquí criterios de dirección ni redactes prompts con esta guía: se sacan de Openfield.

## Trabajar con Openfield

Necesitas su servidor MCP conectado, además de este.

1. `ver_produccion` y `leer_documento` del guion vigente, y revisa los adjuntos (referencias, fotos de producto, comentarios del cliente).
2. Acuerda el estilo con el usuario. En Openfield, `get_skill("storyboard")` sin estilo devuelve el método y la lista de estilos disponibles; con `style` (por ejemplo `"cinematic"`) suma el look y el lenguaje de plano de ese estilo. Síguela para escribir la lista de planos, y antes de cada prompt consulta `search_prompt_library`.
3. Guarda la lista aquí, en el formato de abajo, y **espera la aprobación** antes de generar frames.
4. Con la lista aprobada, genera en Openfield las hojas de personaje, las referencias y los frames, como indica su skill.
5. Trae cada frame aprobado a la tarjeta de la producción y arma el storyboard (abajo).

Si Openfield no está conectado, dilo al usuario. Puedes dejar la lista de planos en este formato con lo que el guion y el equipo definan, pero no generes frames ni decidas el look por tu cuenta.

## Formato de la lista de planos

Archivo `Planos_<pieza>_v<n>.md`, con estas secciones y en este orden. El contenido de cada una sale de la skill de Openfield; se escribe en español, y los bloques de prompt, en inglés dentro de un bloque de código.

```markdown
# <Proyecto> — <Pieza> — Lista de planos

**Planos v1 · <fecha> · estilo: <cinematográfico | anime | stop motion…> · <duración> a <fps> · base: Guion_<pieza>_v<n>.md**

## 1. Idea narrativa
## 2. Motivos visuales
## 3. Look y continuidad
## 4. Planos
## 5. Ritmo y sonido
## 6. Referencias
## 7. Producción y costo
## 8. Qué hay que aprobar
```

La sección **4. Planos** lleva un bloque por escena del guion, con esta tabla:

```markdown
### ESC. 2 · <LUGAR> — <MOMENTO> (0:10–0:17)
VO 2: «Texto de la locución de esta escena.»

| # | TC | Dur. | Tipo | Acción | Cámara | Gen. | Riesgo |
|---|---|---|---|---|---|---|---|
| 2.1 | 0:10–0:12 | 2" | INS | Qué se ve. | Lente, altura y movimiento. | I2V | B |
| 2.2 **[PROPUESTA]** | 0:12–0:17 | 5" | PS | … | … | REF | M. Plan B: dos cortes |

Transición 2→3: …
SFX: …
```

Reglas de formato:

- **#** es `<escena>.<plano>` y es el nombre del plano en todo lo que sigue: frames, tomas y comentarios.
- **TC** continuo (`m:ss–m:ss`), y la suma de **Dur.** da la duración de la pieza.
- El **estilo** de la línea de versión es el que se usó en Openfield. Una pieza con dos estilos lleva una lista por estilo, cada una en su línea creativa.
- **Tipo**: PG, PM, PP, INS, AÉR o PS (más los que agregue el estilo). **Gen.**: I2V, REF, ENC, RODAJE o ARCHIVO. **Riesgo**: B, M o A; los M y A llevan su plan B en la misma celda. Son los equivalentes en español de las abreviaturas de la skill.
- Los encabezados de columna se escriben exactamente así. El storyboard depende de la columna **Acción**.
- Sin saltos de línea dentro de una celda.
- No se cambia la locución ni el orden de las escenas del guion. Lo que vaya más allá se marca **[PROPUESTA]** y se repite en la sección 8.
- El costo de la sección 7 es de producción (generación). Nunca copies ahí montos de la cotización al cliente.

## Guardar y aprobar

1. `guardar_documento` con el nombre `Planos_<pieza>_v<n>.md`.
2. En la línea del guion, `crear_pieza` con `kind: Lista de planos` y el id del adjunto; si la pieza ya existe, `agregar_version`.
3. `enviar_mensaje` en el hilo: qué se subió y qué decisiones de la sección 8 esperan respuesta.

**No se generan frames hasta que la lista esté aprobada.** El estado de la pieza lo cambia el equipo, no el agente.

## Traer los frames y armar el storyboard

1. Nombra cada frame aprobado `SB_<pieza>_<escena>-<plano>.png` (`SB_L1_2-1.png`). Las hojas de personaje y demás referencias no van al storyboard; si se quieren guardar en la tarjeta, se adjuntan con su propio nombre (`REF_<nombre>.png`).
2. Súbelos a la tarjeta. Este servidor no sube archivos binarios: se arrastran en el panel o se suben con la API (`PUT /api/v1/attachments/file?name=<archivo>&production_id=<id>`, con el archivo como cuerpo; ver `docs/API.md`). Openfield entrega la ruta local de cada imagen.
3. Copia la lista de planos y antepone cada frame al texto de su columna **Acción**: `![2.1](SB_L1_2-1.png) Qué se ve.` Un plano sin frame se deja con su texto.
4. Cambia la línea de versión a `**Storyboard v1 · <fecha> · …**`, guárdalo como `Storyboard_<pieza>_v<n>.md` y regístralo como pieza `Storyboard` en la misma línea.
5. Avisa en el hilo qué planos tienen frame y cuáles faltan.

Para insertar tomas de video, audios y cortes más adelante, sigue la guía `storyboard`.
