import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export function SectionHeading({
  title,
  description,
  icon,
  badge,
  viewAllTo,
  viewAllLabel = 'View All',
  action,
  className
}) {
  return (
    <div className={cn('mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="space-y-1">
        {(icon || badge) && (
          <div className="flex items-center gap-2">
            {icon && <span className="text-[#8B5CF6]">{icon}</span>}
            {badge && (
              <span className="text-[11px] font-semibold uppercase tracking-widest text-[#38BDF8]">
                {badge}
              </span>
            )}
          </div>
        )}
        <h2 className="text-xl font-bold tracking-tight text-[#F8FAFC] sm:text-2xl">
          {title}
        </h2>
        {description && (
          <p className="max-w-2xl text-sm leading-relaxed text-[#A1A1AA]">
            {description}
          </p>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {action}
        {viewAllTo && (
          <Link
            to={viewAllTo}
            className="group inline-flex items-center gap-1 text-xs font-semibold text-[#38BDF8] hover:text-[#F8FAFC] transition-colors"
          >
            <span>{viewAllLabel}</span>
            <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  )
}
