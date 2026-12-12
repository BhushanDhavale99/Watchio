import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { cn } from '@/lib/utils'

const TONE_STYLES = {
  error: {
    container: 'border-red-500/35 bg-red-500/10 text-red-200',
    icon: AlertCircle,
    iconColor: 'text-red-400',
    role: 'alert'
  },
  success: {
    container: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200',
    icon: CheckCircle2,
    iconColor: 'text-emerald-400',
    role: 'status'
  },
  info: {
    container: 'border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#E0F2FE]',
    icon: Info,
    iconColor: 'text-[#38BDF8]',
    role: 'status'
  }
}

export function AuthNotice({ tone = 'error', children, onDismiss, className }) {
  const cfg = TONE_STYLES[tone] || TONE_STYLES.error
  const Icon = cfg.icon

  return (
    <div
      role={cfg.role}
      className={cn(
        'flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed',
        cfg.container,
        className
      )}
    >
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', cfg.iconColor)} aria-hidden="true" />
      <div className="flex-1">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="rounded-lg p-0.5 opacity-75 hover:opacity-100 transition-opacity"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
