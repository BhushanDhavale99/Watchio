import { forwardRef, useState } from 'react'
import { Search, X, Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'

const baseFieldStyles =
  'flex w-full rounded-xl bg-[#0D1020] border border-white/12 px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#9CA3AF] transition-colors focus-visible:outline-none focus-visible:border-[#8B5CF6] focus-visible:ring-2 focus-visible:ring-[#8B5CF6]/35 disabled:cursor-not-allowed disabled:opacity-50'

export const Input = forwardRef(function Input({ className, type = 'text', error, ...props }, ref) {
  return (
    <input
      ref={ref}
      type={type}
      aria-invalid={Boolean(error) || undefined}
      className={cn(
        baseFieldStyles,
        error && 'border-red-500/60 focus-visible:border-red-400 focus-visible:ring-red-500/30',
        className
      )}
      {...props}
    />
  )
})

export const Textarea = forwardRef(function Textarea({ className, rows = 4, error, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      rows={rows}
      aria-invalid={Boolean(error) || undefined}
      className={cn(
        baseFieldStyles,
        'resize-y min-h-[96px]',
        error && 'border-red-500/60 focus-visible:border-red-400 focus-visible:ring-red-500/30',
        className
      )}
      {...props}
    />
  )
})

export const SearchInput = forwardRef(function SearchInput(
  { className, containerClassName, value, onClear, placeholder = 'Search movies or TV series...', ...props },
  ref
) {
  return (
    <div className={cn('relative flex items-center w-full', containerClassName)}>
      <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
      <Input
        ref={ref}
        type="search"
        value={value}
        placeholder={placeholder}
        className={cn('pl-10 pr-9', className)}
        {...props}
      />
      {Boolean(value) && onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear search query"
          className="absolute right-2.5 rounded-lg p-1 text-[#A1A1AA] hover:bg-white/10 hover:text-white transition-colors"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  )
})

export const PasswordInput = forwardRef(function PasswordInput({ className, error, ...props }, ref) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="relative flex items-center w-full">
      <Input
        ref={ref}
        type={visible ? 'text' : 'password'}
        error={error}
        className={cn('pr-10', className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        className="absolute right-2.5 rounded-lg p-1.5 text-[#A1A1AA] hover:bg-white/10 hover:text-white transition-colors"
      >
        {visible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
      </button>
    </div>
  )
})

/**
 * Accessible form field wrapper providing label, helper description, and error state.
 */
export function FormField({ id, label, description, error, required = false, children, className }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold tracking-wide text-[#F8FAFC]">
          {label}
          {required && <span className="ml-1 text-[#EC4899]" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {description && !error && (
        <p className="text-xs text-[#A1A1AA]">{description}</p>
      )}
      {error && (
        <p role="alert" className="text-xs font-medium text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}
