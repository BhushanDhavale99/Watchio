import { cn } from '@/lib/utils'

export function Skeleton({ className, ...props }) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-xl bg-[#191E32]/85',
        className
      )}
      {...props}
    />
  )
}
