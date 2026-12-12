import { forwardRef } from 'react'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

export const Tabs = TabsPrimitive.Root

export const TabsList = forwardRef(function TabsList({ className, ...props }, ref) {
  return (
    <TabsPrimitive.List
      ref={ref}
      className={cn(
        'inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#0D1020] p-1 text-[#A1A1AA]',
        className
      )}
      {...props}
    />
  )
})

export const TabsTrigger = forwardRef(function TabsTrigger({ className, ...props }, ref) {
  return (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] data-[state=active]:bg-[#191E32] data-[state=active]:text-[#F8FAFC] data-[state=active]:border data-[state=active]:border-[#8B5CF6]/40 hover:text-[#F8FAFC]',
        className
      )}
      {...props}
    />
  )
})

export const TabsContent = forwardRef(function TabsContent({ className, ...props }, ref) {
  return (
    <TabsPrimitive.Content
      ref={ref}
      className={cn('mt-4 focus-visible:outline-none', className)}
      {...props}
    />
  )
})

/**
 * Reusable SegmentedControl for switching discrete visual modes
 * (e.g., Movie vs Movie / TV Series vs TV Series / Season vs Season).
 */
export function SegmentedControl({ options, value, onChange, className }) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#0D1020] p-1',
        className
      )}
    >
      {options.map((opt, idx) => {
        const isActive = opt.id === value
        const handleKeyDown = (e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
          e.preventDefault()
          const nextIdx =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? options.length - 1
                : e.key === 'ArrowRight'
                  ? (idx + 1) % options.length
                  : (idx - 1 + options.length) % options.length
          onChange(options[nextIdx].id)
          e.currentTarget.parentElement?.querySelectorAll('[role="tab"]')?.[nextIdx]?.focus()
        }
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onKeyDown={handleKeyDown}
            onClick={() => onChange(opt.id)}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer',
              isActive
                ? 'bg-[#8B5CF6] text-white'
                : 'text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
            )}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * Clickable FilterChip for genre or attribute previews.
 */
export function FilterChip({ label, active = false, disabled = false, onClick, className }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap',
        active
          ? 'bg-[#38BDF8]/15 border-[#38BDF8]/60 text-[#F8FAFC]'
          : 'bg-[#121627] border-white/[0.08] text-[#A1A1AA] hover:border-white/20 hover:text-[#F8FAFC]',
        className
      )}
    >
      {label}
    </button>
  )
}

/**
 * RemovableChip displaying an active tag with an accessible dismiss action.
 */
export function RemovableChip({ label, onRemove, className }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full bg-[#191E32] border border-[#8B5CF6]/35 px-3 py-1 text-xs font-medium text-[#F8FAFC]',
        className
      )}
    >
      <span>{label}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${label}`}
          className="rounded-full p-0.5 text-[#A1A1AA] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </span>
  )
}
