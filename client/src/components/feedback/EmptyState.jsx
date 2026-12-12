import { Link } from 'react-router-dom'
import { Film } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  actionTo,
  onAction,
  className
}) {
  return (
    <div
      className={cn(
        'mx-auto flex max-w-lg flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-[#121627]/70 px-6 py-12 text-center',
        className
      )}
    >
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#191E32] text-[#8B5CF6]">
        {icon || <Film className="h-6 w-6" aria-hidden="true" />}
      </div>
      <h3 className="text-lg font-bold text-[#F8FAFC]">{title}</h3>
      {description && (
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#A1A1AA]">
          {description}
        </p>
      )}
      {actionLabel && (
        <div className="mt-6">
          {actionTo ? (
            <Button asChild variant="primary" size="md">
              <Link to={actionTo}>{actionLabel}</Link>
            </Button>
          ) : (
            <Button variant="primary" size="md" onClick={onAction}>
              {actionLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
