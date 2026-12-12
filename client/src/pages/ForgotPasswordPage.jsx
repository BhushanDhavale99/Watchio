import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Mail, ArrowLeft } from 'lucide-react'
import { WatchioLogo } from '@/components/common/WatchioLogo'
import { Card } from '@/components/ui/card'
import { FormField, Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { AuthNotice } from '@/components/auth/AuthNotice'
import { authService } from '@/services/authService'
import { validateEmail } from '@/lib/auth/validation'
import { BRAND, ROUTES } from '@/config/constants'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [formError, setFormError] = useState('')
  const [sent, setSent] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return undefined
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  async function handleSubmit(e) {
    e.preventDefault()
    if (submitting || cooldown > 0) return

    const emailErr = validateEmail(email)
    setFieldError(emailErr)
    setFormError('')
    setSent(false)
    if (emailErr) return

    setSubmitting(true)
    try {
      const result = await authService.requestPasswordReset(email)
      if (!result.ok) {
        setFormError(result.error.message)
        return
      }
      setSent(true)
      setCooldown(30)
    } finally {
      setSubmitting(false)
    }
  }

  const disabled = submitting || cooldown > 0

  return (
    <Card variant="authGlass" className="w-full p-6 sm:p-8 space-y-6">
      <div className="space-y-2 text-center">
        <div className="flex justify-center">
          <WatchioLogo variant="icon" size="lg" />
        </div>
        <h1 className="text-2xl font-extrabold text-[#F8FAFC]">Forgot password?</h1>
        <p className="text-xs text-[#A1A1AA]">
          Enter your email to receive a {BRAND.name} password reset link.
        </p>
      </div>

      {formError && <AuthNotice tone="error">{formError}</AuthNotice>}
      {sent && (
        <AuthNotice tone="success">
          If an account exists for that email, a reset link is on its way.
        </AuthNotice>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <FormField id="forgot-email" label="Email address" required error={fieldError}>
          <Input
            id="forgot-email"
            type="email"
            value={email}
            error={Boolean(fieldError)}
            disabled={submitting}
            onChange={(e) => {
              setEmail(e.target.value)
              setFieldError('')
            }}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
          />
        </FormField>

        <Button type="submit" variant="brand" size="lg" className="w-full" isLoading={submitting} disabled={disabled}>
          <Mail className="h-4 w-4" aria-hidden="true" />
          <span>{cooldown > 0 ? `Resend available in ${cooldown}s` : 'Send reset link'}</span>
        </Button>
      </form>

      <div className="pt-1 text-center text-xs text-[#A1A1AA]">
        <Link to={ROUTES.LOGIN} className="inline-flex items-center gap-1 hover:text-[#F8FAFC] transition-colors">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to sign in</span>
        </Link>
      </div>
    </Card>
  )
}
