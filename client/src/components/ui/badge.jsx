import { cva } from 'class-variance-authority'
import { CheckCircle2, Sparkles, Clock, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide transition-colors select-none border',
  {
    variants: {
      variant: {
        default: 'bg-white/[0.06] text-[#F8FAFC] border-white/10',
        primary: 'bg-[#8B5CF6]/15 text-[#C4B5FD] border-[#8B5CF6]/35',
        secondary: 'bg-[#38BDF8]/15 text-[#7DD3FC] border-[#38BDF8]/35',
        accent: 'bg-[#EC4899]/15 text-[#F9A8D4] border-[#EC4899]/35',
        success: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        warning: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        destructive: 'bg-red-500/15 text-red-300 border-red-500/30',
        completed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
        plan: 'bg-[#38BDF8]/15 text-[#7DD3FC] border-[#38BDF8]/35',
        new: 'bg-[#8B5CF6]/20 text-[#E9D5FF] border-[#8B5CF6]/45'
      }
    },
    defaultVariants: {
      variant: 'default'
    }
  }
)

/**
 * Accessible status & classification badge with optional semantic icon support
 * so status never relies on color alone.
 */
export function Badge({ className, variant = 'default', icon, showDefaultIcon = false, children, ...props }) {
  let defaultIcon = null
  if (showDefaultIcon && !icon) {
    if (variant === 'completed' || variant === 'success') {
      defaultIcon = <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
    } else if (variant === 'plan') {
      defaultIcon = <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
    } else if (variant === 'new') {
      defaultIcon = <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
    } else if (variant === 'warning' || variant === 'destructive') {
      defaultIcon = <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
    }
  }

  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props}>
      {icon || defaultIcon}
      <span>{children}</span>
    </span>
  )
}
