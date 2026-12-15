---
title: Modelos de generación
when: Antes de generar imágenes o video para una producción (stills, storyboard, bocetos, tomas finales), para elegir el modelo. La lista la define el equipo y puede cambiar; esta guía siempre tiene la vigente.
---

# Guía: modelos de generación

Qué modelos usar al generar para una producción. Vale para todas las producciones, desde ahora, hasta que esta lista cambie. Si no se pide otra cosa, se usa el marcado **por defecto**; los marcados **mejor calidad** son para cuando la pieza lo justifique o el equipo lo pida.

No uses modelos fuera de esta lista (por ejemplo, los más baratos para ahorrar) sin consultarlo antes en el hilo de la producción.

## Imagen

| Modelo | Ajustes | Cuándo |
|---|---|---|
| Nano Banana 2.1 | 2K | **Por defecto** |
| Nano Banana 3 | | **Mejor calidad** |
| GPT Image 2.6 | 2K, calidad high | |
| Seedream 5.5 | 2K | **Mejor calidad**, pero con mala física: evítalo si hay manos, líquidos u objetos que interactúan |

## Video: bocetos

Para pruebas de concepto, animatics y cualquier toma que todavía no está aprobada.

| Modelo | Ajustes | Cuándo |
|---|---|---|
| HappyWan | 720p | **Por defecto** |
| Seedance 2.5 | draft, 480p | **Mejor calidad** |
| MiniMax H3 | 720p | |
| Kling 4.5 | draft | |

## Video: producción

Para las tomas finales, una vez aprobado el boceto.

| Modelo | Ajustes | Cuándo |
|---|---|---|
| HappyWan | 1080p | **Por defecto** |
| Seedance 2.5 | 1080p, escalado con Openfield desde el draft de 480p ya aprobado | **Mejor calidad** |
| Kling 4.5 | 1080p | |

Con Seedance 2.5 no se genera de nuevo a 1080p: se aprueba el draft de 480p y se escala ese mismo clip a 1080p en Openfield, así la toma final queda igual al boceto.

## En la práctica

- La generación se hace en Openfield: busca ahí el id y el proveedor de cada modelo.
- Al dejar un boceto o una toma en el hilo, di qué modelo y qué ajustes usaste.
- Si un modelo de la lista no está disponible o falla, avisa en el hilo antes de cambiarlo por otro.
- La lista se actualiza aquí y se avisa en el canal de métodos del equipo.
