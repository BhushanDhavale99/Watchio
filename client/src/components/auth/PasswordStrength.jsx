import { getPasswordStrength } from '@/lib/auth/validation'
import { cn } from '@/lib/utils'

const SEGMENT_COLORS = [
  'bg-red-500/80',
  'bg-amber-400',
  'bg-[#38BDF8]',
  'bg-emerald-400'
]

export function PasswordStrength({ password }) {
  const { score, label } = getPasswordStrength(password)

  return (
    <div className="space-y-1.5 pt-1" aria-live="polite">
      <div className="flex gap-1.5">
        {[0, 1, 2, 3].map((idx) => (
          <span
            key={idx}
            className={cn(
              'h-1.5 flex-1 rounded-full transition-colors',
              score > idx ? SEGMENT_COLORS[Math.min(score - 1, 3)] : 'bg-white/10'
            )}
          />
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-[#A1A1AA]">
        <span>8+ characters, with a letter and a number.</span>
        {label && <span className="font-semibold text-[#F8FAFC]">{label}</span>}
      </div>
    </div>
  )
}
