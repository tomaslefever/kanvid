import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** Markdown del visor. Se carga aparte para no engordar el arranque del panel. */
export default function MarkdownView({ text }: { text: string }) {
  return (
    <article className="md">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          // Las imágenes externas no se cargan solas: quedan como link.
          img: ({ src, alt }) => (
            <a href={typeof src === 'string' ? src : undefined} target="_blank" rel="noopener noreferrer">
              {alt || 'imagen'}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
    </article>
  )
}
