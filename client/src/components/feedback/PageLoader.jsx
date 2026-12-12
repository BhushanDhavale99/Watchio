import { WatchioLogo } from '@/components/common/WatchioLogo'
import { Spinner } from './Spinner'

/**
 * Route-level suspense/loading fallback respecting Watchio's dark cinema visual identity.
 */
export function PageLoader({ label = 'Preparing cinematic view...' }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-4 px-4 py-16 text-center"
    >
      <WatchioLogo variant="icon" size="lg" />
      <div className="flex items-center gap-2.5 text-sm text-[#A1A1AA]">
        <Spinner size="sm" label={label} />
        <span>{label}</span>
      </div>
    </div>
  )
}
