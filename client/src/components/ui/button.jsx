import { forwardRef } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#080912] disabled:pointer-events-none disabled:opacity-50 cursor-pointer active:scale-[0.98]',
  {
    variants: {
      variant: {
        primary:
          'bg-[#8B5CF6] text-[#F8FAFC] hover:bg-[#7C3AED] shadow-sm',
        secondary:
          'bg-[#191E32] text-[#F8FAFC] border border-white/10 hover:bg-[#232944] hover:border-white/20',
        outline:
          'border border-white/15 bg-transparent text-[#F8FAFC] hover:bg-white/[0.06] hover:border-[#8B5CF6]/60',
        ghost:
          'bg-transparent text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.06]',
        destructive:
          'bg-red-500/15 text-red-300 border border-red-500/30 hover:bg-red-500/25 hover:text-red-200',
        brand:
          'watchio-gradient-brand text-white hover:opacity-95 shadow-sm'
      },
      size: {
        sm: 'h-9 px-3.5 text-xs',
        md: 'h-10 px-4 text-sm',
        lg: 'h-12 px-6 text-sm',
        icon: 'h-10 w-10 p-0'
      }
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md'
    }
  }
)

export const Button = forwardRef(function Button(
  {
    className,
    variant,
    size,
    asChild = false,
    isLoading = false,
    disabled,
    children,
    ...props
  },
  ref
) {
  const Comp = asChild ? Slot : 'button'

  if (asChild) {
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      >
        {children}
      </Comp>
    )
  }

  return (
    <Comp
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading && <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </Comp>
  )
})
