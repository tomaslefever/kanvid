# Kanvid

Panel para llevar el control de producciones audiovisuales hechas con IA: un tablero kanban y un chat de equipo en la misma herramienta, autoalojado y con servidor MCP para operarlo desde Claude u otros agentes.

Cada producción es una tarjeta que avanza por cinco etapas (brief, generación IA, edición, revisión, entregado) y tiene su propio hilo de conversación, con links (Drive, Dropbox, Frame.io…) y archivos de hasta 20 MB.

## Qué incluye

- **Tablero kanban** con arrastrar y soltar, responsable, entidades, herramientas usadas y fecha de entrega.
- **Participantes por tarjeta:** cada producción la ven quien la creó, su responsable, los participantes y los administradores.
- **Oportunidades** (solo administradores): solicitudes y cotizaciones en su propio tablero, con monto, hilo y adjuntos, y un botón para convertir la ganada en producción.
- **Entidades** (clientes, marcas, agencias, proveedores) asignables a oportunidades y producciones.
- **Chat** por producción y por canales, con links y archivos adjuntos. Los canales se renombran y se borran desde el menú o desde su encabezado (un administrador o quien lo creó).
- **Archivos** arrastrando a una tarjeta o al chat, con visor integrado (imágenes, video, audio, PDF, Markdown); se guardan en disco o en un bucket S3 o compatible.
- **Imágenes livianas:** los PNG y JPG se guardan como WebP (calidad 80, misma resolución) al subirlos por el panel, la API o el MCP, y las imágenes se descargan de a tres, primero las que están a la vista, con su hueco reservado. GIF, SVG y video quedan tal cual. `npm run webp -- --si` convierte las que ya estaban subidas.
- **Guion y storyboard en Markdown:** un `.md` adjunto puede insertar los demás adjuntos de su tarjeta con `![texto](archivo)`: imágenes, video y audio (con mini reproductor). El storyboard es el guion con el still de cada escena.
- **Videos pesados por Google Drive:** lo que supera los 20 MB se sube a Drive compartido como «Cualquier persona con el enlace» y se pega el link; el panel muestra su miniatura y lo reproduce.
- **Validador de propuestas:** cada producción tiene líneas creativas y cada línea lleva las piezas que haga falta (guion, storyboard, montajes…), con versiones numeradas, votos del equipo (a favor, con cambios, en contra) y estado por pieza, de borrador a aprobada por el cliente.
- **Comentarios en la línea de tiempo:** en video y audio cada comentario queda anclado a su segundo y aparece como marca; se resuelven uno a uno.
- **Link de revisión para el cliente:** una dirección sin cuenta con una o varias piezas y material de apoyo; el cliente ve la pieza al centro, comenta sobre la línea de tiempo y aprueba o pide cambios por pieza. La respuesta cambia el estado de la pieza y queda en el hilo.
- **Aviso sonoro** cuando llega un mensaje nuevo a un canal o hilo, con la pestaña a la vista.
- **Tiempo real** entre todos los navegadores, sin servicios externos: triggers de Postgres, `LISTEN/NOTIFY` y Server-Sent Events.
- **Cuentas por invitación** con correo y clave, cambio y recuperación de clave ([Better Auth](https://www.better-auth.com), autoalojado).
- **Correo** por [Mailtrap](https://mailtrap.io) o cualquier SMTP; opcional.
- **API REST** con claves por miembro y referencia OpenAPI 3.1.
- **Servidor MCP** integrado, con 35 herramientas (26 para quien no es administrador), **guías de guion, lista de planos y storyboard** que el agente lee desde el propio MCP, y dos **skills** para Claude.
- **Un solo contenedor** (API + frontend) sobre Postgres. Los archivos se guardan en un volumen o en un bucket.

## Inicio rápido

Con Docker:

```bash
git clone https://github.com/tomaslefever/kanvid.git
cd kanvid
cp .env.example .env      # definir POSTGRES_PASSWORD (solo letras y números)
docker compose up -d --build
```

Abrir `http://localhost:8787` y crear la cuenta de administrador. Para desplegarlo en un servidor, ver [Desplegar en Easypanel](#desplegar-en-easypanel) o [Docker Compose](#docker-compose-cualquier-servidor). Para trabajar en el código, ver [Desarrollo local](#desarrollo-local).

## Tecnología

Node 24 (ejecuta TypeScript directamente), [Hono](https://hono.dev), Postgres, Better Auth, React 19, Vite, Tailwind CSS y dnd-kit. La interfaz está en español.

## Cuentas

La autenticación usa [Better Auth](https://www.better-auth.com), una librería que corre dentro del propio servidor: no depende de ningún servicio externo.

- **Primer uso:** al abrir el panel vacío se crea la cuenta de administrador.
- **Invitar:** en **Equipo**, el admin escribe nombre y correo. La persona recibe un link (válido 7 días, un solo uso) y define su propia clave. No hay registro público.
- **Cambiar clave:** ícono de llave junto al nombre, abajo a la izquierda.
- **Recuperar clave:** «¿Olvidaste tu clave?» en el ingreso envía un link por correo (válido 1 hora). Un admin también puede mandar ese link desde **Equipo**.
- **Sin correo configurado** (ni `MAILTRAP_TOKEN` ni `SMTP_URL`): nada se envía. El link de cada invitación o restablecimiento se le muestra al admin en pantalla para que lo comparta a mano, y «¿Olvidaste tu clave?» solo deja el link en el log del servidor.

## Quién ve qué

| | Administrador | Miembro |
| --- | --- | --- |
| Producciones | Todas | Las que creó, las que tiene a cargo, donde es participante y las marcadas «visible para todo el equipo» |
| Oportunidades (montos, cotizaciones, hilo, adjuntos) | Todas | Ninguna |
| Entidades | Todas | Las asignadas a producciones que ve |
| Canales | Todos | Todos |

- Una producción nueva la ve solo quien la crea (y los admins) hasta que se le asignan responsable o participantes. Los participantes los cambia un admin o quien la creó; abrirla a todo el equipo es decisión de un admin.
- Al **convertir** una oportunidad se crea una producción en Brief con su título, descripción y entidades. El monto, el hilo comercial y sus adjuntos se quedan en la oportunidad.
- La restricción se aplica en el servidor: tablero, hilos, archivos, tiempo real, API y MCP.
- Las producciones que existían antes de esta función quedan visibles para todo el equipo.

## Correo con Mailtrap

1. En [Mailtrap](https://mailtrap.io), verificar el dominio en **Sending Domains** y copiar el token de API de ese dominio.
2. Definir en el servidor `MAILTRAP_TOKEN=<token>` y `MAIL_FROM=Panel de producciones <no-reply@tu-dominio.com>` (el remitente debe ser del dominio verificado).

Para probar sin enviar correos reales, usar el **Email Sandbox**: `MAILTRAP_TOKEN` con el token del sandbox y `MAILTRAP_INBOX_ID` con el id de la bandeja (el número en su URL). Los correos quedan en esa bandeja.

Si están `MAILTRAP_TOKEN` y `SMTP_URL` a la vez, se usa Mailtrap.

## API y MCP

Cada miembro crea sus claves en el panel (ícono de enchufe, abajo a la izquierda). Con una clave se puede usar:

- **Servidor MCP** en `/mcp`, incluido en el mismo servicio, para que Claude u otro agente opere el tablero y el chat. Conexión y herramientas en [docs/MCP.md](docs/MCP.md).
- **Skills** para Claude en [`skills/`](skills): operar el panel y armar reportes de estado.
- **API REST** en `/api/v1` para scripts y automatizaciones. Guía en [docs/API.md](docs/API.md) y referencia OpenAPI en `/api/v1/openapi.json`.

## Archivos: disco o bucket S3

Por defecto los archivos subidos se guardan en el mismo servicio, en `DATA_DIR/uploads` (el volumen `/data` del contenedor). No hace falta configurar nada.

Para guardarlos en un bucket, define `S3_BUCKET` y las credenciales. Sirve Amazon S3 y cualquier servicio compatible: Cloudflare R2, Backblaze B2, DigitalOcean Spaces, o un MinIO, SeaweedFS o Garage en tu propio servidor.

```
S3_BUCKET=kanvid
S3_ENDPOINT=https://<cuenta>.r2.cloudflarestorage.com
S3_REGION=auto
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
```

- El bucket debe ser **privado**: el panel sube y descarga por su cuenta y sigue exigiendo sesión o clave de API para cada archivo.
- La credencial necesita leer, escribir y borrar objetos en ese bucket.
- Al activarlo, los archivos que ya estaban en disco se siguen sirviendo desde ahí; no se migran solos. Mantén el volumen `/data`: también guarda el secreto de las sesiones.
- Al arrancar, el servidor comprueba el bucket y deja el resultado en el log.

## Desplegar en Easypanel

1. **Postgres:** en el proyecto, crear un servicio *Postgres* (por ejemplo `panel-db`, base `panel`). Copiar su *Internal Connection URL*.
2. **App:** crear un servicio *App* con origen **GitHub** apuntando a este repositorio, rama `main`, build tipo **Dockerfile**.
3. **Environment** de la app:
   ```
   DATABASE_URL=<Internal Connection URL del Postgres>
   APP_URL=https://tu-dominio.com
   COOKIE_SECURE=1
   MAILTRAP_TOKEN=<token de Mailtrap>
   MAIL_FROM=Panel de producciones <no-reply@tu-dominio.com>
   ```
   El correo es opcional (ver **Cuentas**).
4. **Mounts:** agregar un *Volume* con mount path `/data`. Ahí quedan los archivos subidos y el secreto de las sesiones; sin él se pierden en cada despliegue.
5. **Domains:** apuntar el dominio al puerto **8787** con HTTPS.
6. Desplegar, abrir el dominio y crear la cuenta de administrador.

El esquema de la base se aplica solo en el primer arranque.

## Docker Compose (cualquier servidor)

```bash
cp .env.example .env      # definir POSTGRES_PASSWORD (solo letras y números)
docker compose up -d --build
```

Queda en `http://localhost:8787`. Incluye Postgres y dos volúmenes: `db` (base) y `uploads` (archivos).

## Variables del servidor

| Variable | Para qué |
| --- | --- |
| `DATABASE_URL` | Postgres a usar (`postgres://usuario:clave@host:5432/panel`). Obligatoria en Docker. |
| `APP_URL` | Dirección pública del panel, sin barra final. Se usa en los links de los correos y para validar el origen de las peticiones. |
| `COOKIE_SECURE=1` | Ponerla siempre que se sirva por HTTPS. |
| `MAILTRAP_TOKEN` | Token de API de Mailtrap para enviar correos. Opcional. |
| `MAILTRAP_INBOX_ID` | Id de bandeja del Email Sandbox de Mailtrap; solo para pruebas. |
| `SMTP_URL` | Alternativa a Mailtrap: cualquier SMTP, p. ej. `smtps://usuario:clave@host:465`. |
| `MAIL_FROM` | Remitente de los correos. |
| `AUTH_SECRET` | Secreto para firmar sesiones. Si falta, se genera uno y se guarda en `DATA_DIR/auth-secret`. |
| `CLIENT_IP_HEADER_NAME` | Solo si hay otro proxy delante del de Easypanel (p. ej. Cloudflare): header que trae la IP real del visitante, como `cf-connecting-ip`. Se usa para el límite de intentos de ingreso. |
| `PORT`, `HOST` | Dónde escucha (imagen Docker: `0.0.0.0:8787`). |
| `DATA_DIR` | Carpeta de archivos subidos y del secreto (imagen Docker: `/data`). |
| `S3_BUCKET` | Si se define, los archivos nuevos van a este bucket en vez del disco. |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Credenciales del bucket (obligatorias con `S3_BUCKET`). |
| `S3_ENDPOINT` | URL del servicio compatible con S3. Si falta, se usa Amazon S3 en `S3_REGION`. |
| `S3_REGION` | Región (por defecto `us-east-1`; en Cloudflare R2, `auto`). |
| `S3_PREFIX` | Carpeta dentro del bucket, para compartirlo con otros usos. |
| `S3_FORCE_PATH_STYLE` | `0` para direcciones `bucket.endpoint` en vez de `endpoint/bucket`. |

## Desarrollo local

Requiere Node 24 o superior. Dos procesos, cada uno en su terminal:

```powershell
npm run server
```

```powershell
npm run dev
```

- `npm run server` levanta la API en `http://127.0.0.1:8787`. Sin `DATABASE_URL` arranca además un Postgres local (binarios del paquete `embedded-postgres`, puerto 54329).
- `npm run dev` levanta el frontend, que reenvía `/api` al servidor.
- `npm run reset -- --si` borra todos los datos (cuentas, producciones, mensajes, archivos).
- `VITE_BACKEND=demo` en `.env.local` corre el frontend sin servidor, con datos solo en el navegador.

En Windows, si la ruta del proyecto tiene caracteres no ASCII (por ejemplo un usuario con tilde), Postgres no arranca desde ahí; en ese caso sus binarios y datos van a `C:\ProgramData\panel-producciones`.

## Cómo funciona el tiempo real

Cada tabla tiene un trigger que hace `pg_notify('panel_changes', <tabla>)`. El servidor mantiene una conexión con `LISTEN panel_changes` y reenvía cada aviso a los navegadores por Server-Sent Events (`/api/events`); el frontend relee la tabla que cambió.

## Respaldo

Hay que respaldar dos cosas: la base Postgres (`pg_dump`) y el volumen `/data` (archivos subidos). Si usas un bucket, los archivos nuevos están ahí y su respaldo depende de ese servicio.

## Estructura

- `server/index.ts`: API (datos, equipo, archivos, SSE, claves y `/api/v1`). `server/openapi.ts`: referencia de la API pública. `server/mcp.ts`: servidor MCP. `server/auth.ts`: Better Auth. `server/mail.ts`: correo (Mailtrap o SMTP). `server/db.ts`: conexión, Postgres local y `LISTEN`. `server/schema.sql`: tablas y triggers.
- `src/lib/types.ts`: modelos y la interfaz `Backend`; `api-backend.ts` (servidor) y `local-backend.ts` (demo) la implementan.
- `src/store.tsx`: estado global y refresco en tiempo real.
- `src/components/`: tablero, vista de producción, chat, equipo, login.

## Licencia

[MIT](LICENSE).
