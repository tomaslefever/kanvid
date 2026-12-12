import type { Profile } from '../lib/types'
import { colorFor, initials } from '../lib/util'

export function Avatar({ profile, size = 24 }: { profile: Profile | undefined; size?: number }) {
  const name = profile?.full_name ?? 'Usuario eliminado'
  return (
    <span
      title={name}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-accent-ink select-none"
      style={{ width: size, height: size, fontSize: size * 0.42, background: colorFor(profile?.id ?? '?') }}
    >
      {initials(name)}
    </span>
  )
}
