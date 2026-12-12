import { AlertTriangle } from 'lucide-react'
import { WatchioLogo } from '@/components/common/WatchioLogo'
import { Card } from '@/components/ui/card'
import { BRAND } from '@/config/constants'

export function AuthConfigError() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#080912] px-4 text-[#F8FAFC]">
      <Card variant="elevated" className="w-full max-w-md space-y-4 p-6 sm:p-8 text-center">
        <div className="flex justify-center">
          <WatchioLogo variant="icon" size="lg" />
        </div>
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/15 text-amber-300">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-extrabold text-[#F8FAFC]">
          Authentication is not configured
        </h1>
        <p className="text-sm text-[#A1A1AA]">
          {BRAND.name} requires <code>VITE_SUPABASE_URL</code> and{' '}
          <code>VITE_SUPABASE_ANON_KEY</code> in your root <code>.env</code> before users can sign in.
        </p>
      </Card>
    </div>
  )
}
