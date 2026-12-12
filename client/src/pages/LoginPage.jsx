import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LogIn } from 'lucide-react'
import { WatchioLogo } from '@/components/common/WatchioLogo'
import { Card } from '@/components/ui/card'
import { FormField, Input, PasswordInput } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { AuthNotice } from '@/components/auth/AuthNotice'
import { useAuth } from '@/hooks/useAuth'
import { authService } from '@/services/authService'
import { validateEmail } from '@/lib/auth/validation'
import { mapAuthError } from '@/lib/auth/authErrors'
import { ROUTES, BRAND } from '@/config/constants'

export default function LoginPage() {
  const { urlError, clearUrlError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const busy = submitting

  const urlMessage = urlError
    ? mapAuthError({ code: urlError.code, message: urlError.description }).message
    : ''

  async function handleSubmit(e) {
    e.preventDefault()
    if (busy) return
    clearUrlError()

    // Fallback to live DOM form values so browser autofill never gets lost if onChange was missed.
    const formData = e.currentTarget instanceof HTMLFormElement ? new FormData(e.currentTarget) : null
    const rawEmail = formData?.get('email')
    const rawPassword = formData?.get('password')
    const currentEmail = typeof rawEmail === 'string' ? rawEmail : email
    const currentPassword = typeof rawPassword === 'string' ? rawPassword : password
    if (currentEmail !== email) setEmail(currentEmail)
    if (currentPassword !== password) setPassword(currentPassword)

    const next = {
      email: validateEmail(currentEmail),
      password: currentPassword ? '' : 'Password is required.'
    }
    setErrors(next)
    setFormError('')
    if (next.email || next.password) return

    setSubmitting(true)
    try {
      const result = await authService.signInWithPassword({
        email: currentEmail,
        password: currentPassword
      })
      if (!result.ok) setFormError(result.error.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Card variant="authGlass" className="w-full p-6 sm:p-8 space-y-6">
      <div className="space-y-2 text-center">
        <div className="flex justify-center">
          <WatchioLogo variant="icon" size="lg" />
        </div>
        <h1 className="text-2xl font-extrabold text-[#F8FAFC]">Sign in to {BRAND.name}</h1>
        <p className="text-xs text-[#A1A1AA]">{BRAND.tagline}</p>
      </div>

      {urlMessage && <AuthNotice tone="error">{urlMessage}</AuthNotice>}
      {formError && <AuthNotice tone="error">{formError}</AuthNotice>}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <FormField id="login-email" label="Email address" required error={errors.email}>
          <Input
            id="login-email"
            name="email"
            type="email"
            value={email}
            error={Boolean(errors.email)}
            disabled={busy}
            onChange={(e) => {
              setEmail(e.target.value)
              setErrors((p) => ({ ...p, email: '' }))
            }}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
          />
        </FormField>

        <FormField id="login-password" label="Password" required error={errors.password}>
          <PasswordInput
            id="login-password"
            name="password"
            value={password}
            error={Boolean(errors.password)}
            disabled={busy}
            onChange={(e) => {
              setPassword(e.target.value)
              setErrors((p) => ({ ...p, password: '' }))
            }}
            placeholder="Enter your password"
            autoComplete="current-password"
          />
        </FormField>

        <div className="flex justify-end text-xs">
          <Link to={ROUTES.FORGOT_PASSWORD} className="font-semibold text-[#38BDF8] hover:underline">
            Forgot password?
          </Link>
        </div>

        <Button type="submit" variant="brand" size="lg" className="w-full" isLoading={submitting} disabled={busy}>
          <LogIn className="h-4 w-4" aria-hidden="true" />
          <span>Sign in</span>
        </Button>
      </form>

      <p className="text-center text-xs text-[#A1A1AA]">
        New to {BRAND.name}?{' '}
        <Link to={ROUTES.SIGNUP} className="font-semibold text-[#38BDF8] hover:underline">
          Create an account
        </Link>
      </p>
    </Card>
  )
}
