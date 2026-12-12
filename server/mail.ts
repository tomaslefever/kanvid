import nodemailer from 'nodemailer'

// Correo por Mailtrap (MAILTRAP_TOKEN, API HTTP) o por cualquier SMTP (SMTP_URL).
// Sin configurar, el panel sigue funcionando: los links se registran en el log
// del servidor y, para invitaciones, se le muestran al admin para compartirlos.

const from = process.env.MAIL_FROM || 'Panel de producciones <no-reply@localhost>'
const smtp = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null

// Mailtrap: con MAILTRAP_INBOX_ID los correos van al sandbox (bandeja de pruebas,
// no llegan a nadie); sin él se envían de verdad desde el dominio verificado.
const mtToken = process.env.MAILTRAP_TOKEN
const mtInbox = process.env.MAILTRAP_INBOX_ID
const mtUrl =
  process.env.MAILTRAP_API_URL ||
  (mtInbox ? `https://sandbox.api.mailtrap.io/api/send/${encodeURIComponent(mtInbox)}` : 'https://send.api.mailtrap.io/api/send')

export const mailEnabled = !!mtToken || smtp !== null

/** "Nombre <correo>" → { name, email } */
function address(s: string) {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(s)
  return m ? { name: m[1].replace(/^"|"$/g, '') || undefined, email: m[2] } : { email: s.trim() }
}

async function sendMailtrap(to: string, subject: string, text: string, html: string) {
  const res = await fetch(mtUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${mtToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: address(from), to: [{ email: to }], subject, text, html, category: 'panel-acceso' }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`Mailtrap respondió ${res.status}: ${(await res.text()).slice(0, 300)}`)
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

interface LinkMail {
  to: string
  name: string
  subject: string
  intro: string
  button: string
  link: string
  expires: string
}

/** Envía un correo con un único link de acción. Devuelve si realmente salió. */
export async function sendLinkMail(m: LinkMail): Promise<boolean> {
  if (!mailEnabled) {
    console.log(`[correo no configurado] ${m.subject} → ${m.to}\n  ${m.link}`)
    return false
  }
  const text = `Hola ${m.name}:\n\n${m.intro}\n\n${m.link}\n\nEl link vence en ${m.expires}. Si no esperabas este correo, ignóralo.`
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1a1d23;max-width:480px">
<p>Hola ${esc(m.name)}:</p>
<p>${esc(m.intro)}</p>
<p><a href="${esc(m.link)}" style="display:inline-block;background:#5b6cf0;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">${esc(m.button)}</a></p>
<p style="color:#667;font-size:13px">El link vence en ${esc(m.expires)}. Si no esperabas este correo, ignóralo.</p>
</div>`
  try {
    if (mtToken) await sendMailtrap(m.to, m.subject, text, html)
    else await smtp!.sendMail({ from, to: m.to, subject: m.subject, text, html })
    return true
  } catch (e) {
    console.error(`No se pudo enviar el correo a ${m.to}:`, (e as Error).message)
    return false
  }
}
