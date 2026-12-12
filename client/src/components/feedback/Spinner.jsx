import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export function Spinner({ size = 'md', className, label = 'Loading' }) {
  const sizes = {
    sm: 'h-4 w-4',
    md: 'h-6 w-6',
    lg: 'h-9 w-9'
  }

  return (
    <span role="status" aria-label={label} className={cn('inline-flex items-center justify-center', className)}>
      <Loader2 className={cn('animate-spin text-[#8B5CF6]', sizes[size])} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  )
}
