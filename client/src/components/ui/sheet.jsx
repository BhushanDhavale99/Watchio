import { forwardRef } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

export const Sheet = DialogPrimitive.Root
export const SheetTrigger = DialogPrimitive.Trigger
export const SheetClose = DialogPrimitive.Close

export const SheetContent = forwardRef(function SheetContent(
  { className, side = 'right', children, ...props },
  ref
) {
  const sideClasses = {
    right: 'inset-y-0 right-0 h-full w-full max-w-xs border-l border-white/10',
    left: 'inset-y-0 left-0 h-full w-full max-w-xs border-r border-white/10',
    top: 'inset-x-0 top-0 border-b border-white/10',
    bottom: 'inset-x-0 bottom-0 border-t border-white/10'
  }

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#080912]/80 backdrop-blur-sm" />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          'fixed z-50 flex flex-col bg-[#0D1020] p-6 text-[#F8FAFC] shadow-[0_24px_60px_rgba(0,0,0,0.9)] focus:outline-none',
          sideClasses[side],
          className
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          aria-label="Close navigation drawer"
          className="absolute right-4 top-4 rounded-xl p-2 text-[#A1A1AA] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
})

export function SheetHeader({ className, ...props }) {
  return <div className={cn('flex flex-col gap-1 pr-8 text-left', className)} {...props} />
}

export const SheetTitle = forwardRef(function SheetTitle({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn('text-base font-bold text-[#F8FAFC]', className)}
      {...props}
    />
  )
})

export const SheetDescription = forwardRef(function SheetDescription({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn('text-xs text-[#A1A1AA]', className)}
      {...props}
    />
  )
})
