import { createApiBackend } from './api-backend'
import { createLocalBackend } from './local-backend'
import type { Backend } from './types'

/**
 * Por defecto: servidor propio sobre Postgres (carpeta server/).
 * Con VITE_BACKEND=demo: datos solo en el navegador, sin servidor.
 */
export const backend: Backend = import.meta.env.VITE_BACKEND === 'demo' ? createLocalBackend() : createApiBackend()
