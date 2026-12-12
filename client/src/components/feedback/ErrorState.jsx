import { AlertCircle, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function ErrorState({
  title = 'Unable to load this content',
  message = 'Something interrupted loading this section. Please try again shortly.',
  onRetry,
  retryLabel = 'Try Again',
  className
}) {
  return (
    <div
      role="alert"
      className={cn(
        'mx-auto flex max-w-md flex-col items-center justify-center rounded-2xl border border-red-500/25 bg-[#121627] px-6 py-10 text-center',
        className
      )}
    >
      <div className="mb-4 flex h-13 w-13 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400">
        <AlertCircle className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-base font-bold text-[#F8FAFC]">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-[#A1A1AA]">{message}</p>
      {onRetry && (
        <div className="mt-5">
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{retryLabel}</span>
          </Button>
        </div>
      )}
    </div>
  )
}
