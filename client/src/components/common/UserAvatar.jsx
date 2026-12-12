import { useState } from 'react'
import { cn } from '@/lib/utils'
import { getSafeAvatarSrc } from '@/lib/auth/validation'

function AvatarInner({ profile, size, className }) {
  const [failed, setFailed] = useState(false)
  const src = getSafeAvatarSrc(profile?.avatar_url)
  const initials = (profile?.username || '?').slice(0, 2).toUpperCase()
  const dims =
    {
      sm: 'h-6 w-6 text-[11px] rounded-lg',
      md: 'h-9 w-9 text-xs rounded-xl',
      lg: 'h-20 w-20 text-2xl rounded-2xl'
    }[size] || 'h-9 w-9 text-xs rounded-xl'

  return src && !failed ? (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn('shrink-0 object-cover border border-[#8B5CF6]/45', dims, className)}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center border border-[#8B5CF6]/45 bg-[#121627] font-extrabold text-[#C4B5FD]',
        dims,
        className
      )}
    >
      {initials}
    </span>
  )
}

export function UserAvatar({ profile, size = 'md', className }) {
  return (
    <AvatarInner
      key={getSafeAvatarSrc(profile?.avatar_url) || 'none'}
      profile={profile}
      size={size}
      className={className}
    />
  )
}
