import { FileText, Link2, Paperclip, Send, Trash2, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { backend } from '../lib/backend'
import type { Attachment, Conv, Message } from '../lib/types'
import { errMsg, fmtDay, fmtSize, fmtTime, linkHost, MAX_FILE_BYTES, normalizeUrl, isTouch } from '../lib/util'
import { useStore } from '../store'
import { AttachmentChip } from './AttachmentChip'
import { Avatar } from './Avatar'

type Pending = { key: string; file: File } | { key: string; url: string }

/** Convierte las URLs http(s) del texto en enlaces. */
function linkify(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"']+)/g).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all text-link underline-offset-2 hover:underline">
        {part}
      </a>
    ) : (
      part
    ),
  )
}

export function Chat({ conv, title, compact = false }: { conv: Conv; title: string; compact?: boolean }) {
  const s = useStore()
  const convKey = 'channel_id' in conv ? `c:${conv.channel_id}` : 'opportunity_id' in conv ? `o:${conv.opportunity_id}` : `p:${conv.production_id}`
  const productionId = 'production_id' in conv ? conv.production_id : null
  const opportunityId = 'opportunity_id' in conv ? conv.opportunity_id : null

  const [messages, setMessages] = useState<Message[] | null>(null)
  const [body, setBody] = useState('')
  const [pending, setPending] = useState<Pending[]>([])
  const [linkOpen, setLinkOpen] = useState(false)
  const [link, setLink] = useState('')
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    const load = () =>
      backend
        .listMessages(conv)
        .then((m) => live && setMessages(m))
        .catch((e) => live && setNotice(errMsg(e)))
    void load()
    const off = backend.subscribe((t) => t === 'messages' && void load())
    return () => {
      live = false
      off()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- convKey identifica la conversación
  }, [convKey])

  const count = messages?.length ?? 0
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [count])

  const byMessage = useMemo(() => {
    const m = new Map<string, Attachment[]>()
    for (const a of s.attachments) {
      if (!a.message_id) continue
      const list = m.get(a.message_id)
      if (list) list.push(a)
      else m.set(a.message_id, [a])
    }
    return m
  }, [s.attachments])

  function addFiles(files: Iterable<File>) {
    const okFiles: Pending[] = []
    const tooBig: string[] = []
    for (const f of files) {
      if (f.size > MAX_FILE_BYTES) tooBig.push(`${f.name} (${fmtSize(f.size)})`)
      else okFiles.push({ key: crypto.randomUUID(), file: f })
    }
    if (okFiles.length) setPending((p) => [...p, ...okFiles])
    setNotice(tooBig.length ? `Supera el máximo de 20 MB: ${tooBig.join(', ')}. Súbelo a Drive y pega el link.` : null)
  }

  function addLink(e: FormEvent) {
    e.preventDefault()
    const url = normalizeUrl(link)
    if (!url) {
      setNotice('Ese link no es válido. Debe ser una dirección web, por ejemplo drive.google.com/…')
      return
    }
    setPending((p) => [...p, { key: crypto.randomUUID(), url }])
    setLink('')
    setLinkOpen(false)
    setNotice(null)
  }

  async function send() {
    const text = body.trim()
    if ((!text && pending.length === 0) || sending) return
    setSending(true)
    setNotice(null)
    try {
      const msg = await backend.sendMessage(conv, text)
      setBody('')
      const target = { message_id: msg.id, production_id: productionId, opportunity_id: opportunityId }
      const failed: string[] = []
      for (const p of pending) {
        try {
          if ('file' in p) await backend.uploadFile(p.file, target)
          else await backend.addLink(p.url, linkHost(p.url), target)
        } catch (e) {
          failed.push(`${'file' in p ? p.file.name : p.url}: ${errMsg(e)}`)
        }
      }
      setPending([])
      if (failed.length) setNotice(`El mensaje se envió, pero no se pudo adjuntar: ${failed.join('; ')}`)
      await s.refresh('attachments')
    } catch (e) {
      setNotice(errMsg(e))
    } finally {
      setSending(false)
    }
  }

  async function remove(m: Message) {
    if (!confirm('¿Eliminar este mensaje y sus adjuntos?')) return
    try {
      await backend.deleteMessage(m.id)
      await s.refresh('attachments')
    } catch (e) {
      setNotice(errMsg(e))
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDropping(false)
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files)
  }

  return (
    <div
      className={`relative flex h-full min-h-0 flex-col ${dropping ? 'outline-2 -outline-offset-2 outline-link' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDropping(true)
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={onDrop}
    >
      <header className={`border-b border-line font-semibold ${compact ? 'px-4 py-2.5' : 'px-5 py-3 text-lg'}`}>{title}</header>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-2 py-3 sm:px-4">
        {messages === null && <p className="text-mute">Cargando mensajes…</p>}
        {messages?.length === 0 && (
          <p className="text-mute">Todavía no hay mensajes. Escribe el primero o arrastra un archivo aquí.</p>
        )}
        {messages?.map((m, i) => {
          const prev = messages[i - 1]
          const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString()
          const author = s.profileById(m.author_id)
          const atts = byMessage.get(m.id) ?? []
          const canDelete = m.author_id === s.me?.id || s.me?.role === 'admin'
          return (
            <Fragment key={m.id}>
              {newDay && (
                <div className="my-3 flex items-center gap-3 text-xs text-mute">
                  <span className="h-px flex-1 bg-line" />
                  <span className="first-letter:uppercase">{fmtDay(m.created_at)}</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              )}
              <div id={`msg-${m.id}`} className="group flex gap-3 rounded-xl px-2 py-2 transition-colors duration-500 hover:bg-raise/60">
                <Avatar profile={author} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="font-semibold">{author?.full_name ?? 'Usuario eliminado'}</span>
                    <span className="text-xs text-mute">{fmtTime(m.created_at)}</span>
                    {canDelete && (
                      <button
                        className="icon-btn ml-auto size-6! opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        aria-label="Eliminar mensaje"
                        onClick={() => void remove(m)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                  {m.body && <p className="m-0 break-words whitespace-pre-wrap">{linkify(m.body)}</p>}
                  {atts.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {atts.map((a) => (
                        <AttachmentChip key={a.id} att={a} siblings={atts} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Fragment>
          )
        })}
      </div>

      <div className="border-t border-line p-2 sm:p-3">
        {notice && (
          <p role="alert" className="mb-2 text-danger">
            {notice}
          </p>
        )}
        {pending.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-2">
            {pending.map((p) => (
              <li key={p.key} className="flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-raise py-1 pr-1 pl-2.5">
                {'file' in p ? <FileText size={14} className="text-mute" /> : <Link2 size={14} className="text-link" />}
                <span className="max-w-56 truncate">{'file' in p ? p.file.name : p.url}</span>
                {'file' in p && <span className="text-xs text-mute">{fmtSize(p.file.size)}</span>}
                <button className="icon-btn size-6!" aria-label="Quitar adjunto" onClick={() => setPending((l) => l.filter((x) => x.key !== p.key))}>
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {linkOpen && (
          <form onSubmit={addLink} className="mb-2 flex gap-2">
            <input
              autoFocus
              className="field"
              placeholder="Pega un link de Drive, Dropbox, Frame.io…"
              aria-label="Link a adjuntar"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setLinkOpen(false)}
            />
            <button className="btn">Agregar</button>
          </form>
        )}
        <div className="flex items-end gap-1.5 rounded-2xl border border-line bg-bg p-2 transition-colors focus-within:border-mute">
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => {
            if (e.target.files) addFiles(e.target.files)
            e.target.value = ''
          }} />
          <button className="icon-btn" aria-label="Adjuntar archivo (máx. 20 MB)" title="Adjuntar archivo (máx. 20 MB)" onClick={() => fileRef.current?.click()}>
            <Paperclip size={16} />
          </button>
          <button className="icon-btn" aria-label="Adjuntar link" title="Adjuntar link" onClick={() => setLinkOpen((v) => !v)}>
            <Link2 size={16} />
          </button>
          <textarea
            rows={1}
            className="max-h-40 min-h-8 flex-1 resize-none bg-transparent px-1 py-1 outline-none placeholder:text-mute/70 [field-sizing:content]"
            placeholder="Escribe un mensaje…"
            aria-label="Mensaje"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onPaste={(e) => e.clipboardData.files.length && addFiles(e.clipboardData.files)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <button
            className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-accent-ink transition-colors hover:bg-white"
            aria-label="Enviar"
            disabled={sending || (!body.trim() && pending.length === 0)}
            onClick={() => void send()}
          >
            <Send size={15} />
          </button>
        </div>
        <p className="mt-1 text-xs text-mute [@media(pointer:coarse)]:hidden">Enter envía · Shift+Enter salto de línea · archivos de hasta 20 MB</p>
      </div>
    </div>
  )
}
