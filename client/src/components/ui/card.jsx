import { forwardRef } from 'react'
import { cva } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const cardVariants = cva('rounded-2xl transition-all duration-200 text-[#F8FAFC]', {
  variants: {
    variant: {
      default: 'bg-[#121627] border border-white/[0.08]',
      elevated: 'bg-[#191E32] border border-white/[0.1] shadow-[0_16px_40px_-14px_rgba(0,0,0,0.7)]',
      interactive:
        'bg-[#121627] border border-white/[0.08] hover:border-[#8B5CF6]/45 hover:bg-[#161B30] hover:-translate-y-0.5 cursor-pointer',
      highlighted: 'watchio-card-gradient-border shadow-[0_14px_34px_-12px_rgba(139,92,246,0.22)]',
      glass: 'bg-[#121627]/75 backdrop-blur-md border border-white/[0.1]',
      // Auth card: OPAQUE on purpose. The animated hex background must never show through it.
      authGlass:
        'bg-[#121627] border border-white/[0.08] shadow-[0_16px_40px_-14px_rgba(0,0,0,0.7)]'
    }
  },
  defaultVariants: {
    variant: 'default'
  }
})

export const Card = forwardRef(function Card({ className, variant, ...props }, ref) {
  return <div ref={ref} className={cn(cardVariants({ variant }), className)} {...props} />
})

export const CardHeader = forwardRef(function CardHeader({ className, ...props }, ref) {
  return <div ref={ref} className={cn('flex flex-col gap-1.5 p-5 sm:p-6', className)} {...props} />
})

export const CardTitle = forwardRef(function CardTitle({ className, ...props }, ref) {
  return (
    <h3
      ref={ref}
      className={cn('text-lg font-bold leading-tight tracking-tight text-[#F8FAFC]', className)}
      {...props}
    />
  )
})

export const CardDescription = forwardRef(function CardDescription({ className, ...props }, ref) {
  return <p ref={ref} className={cn('text-sm text-[#A1A1AA] leading-relaxed', className)} {...props} />
})

export const CardContent = forwardRef(function CardContent({ className, ...props }, ref) {
  return <div ref={ref} className={cn('p-5 pt-0 sm:p-6 sm:pt-0', className)} {...props} />
})

export const CardFooter = forwardRef(function CardFooter({ className, ...props }, ref) {
  return <div ref={ref} className={cn('flex items-center p-5 pt-0 sm:p-6 sm:pt-0', className)} {...props} />
})
