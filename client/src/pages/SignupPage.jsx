import { useState } from 'react'
import { Link } from 'react-router-dom'
import { UserPlus, MailCheck, ArrowLeft } from 'lucide-react'
import { WatchioLogo } from '@/components/common/WatchioLogo'
import { Card } from '@/components/ui/card'
import { FormField, Input, PasswordInput } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { AuthNotice } from '@/components/auth/AuthNotice'
import { PasswordStrength } from '@/components/auth/PasswordStrength'
import { useAuth } from '@/hooks/useAuth'
import { authService } from '@/services/authService'
import {
  normalizeEmail,
  validateEmail,
  validatePassword,
  validatePasswordConfirmation,
  validateUsername
} from '@/lib/auth/validation'
import { mapAuthError } from '@/lib/auth/authErrors'
import { BRAND, ROUTES } from '@/config/constants'

export default function SignupPage() {
  const { urlError, clearUrlError } = useAuth()
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [confirmationEmail, setConfirmationEmail] = useState('')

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
    const rawUsername = formData?.get('username')
    const rawEmail = formData?.get('email')
    const rawPassword = formData?.get('password')
    const rawConfirmPassword = formData?.get('confirmPassword')
    const currentUsername = typeof rawUsername === 'string' ? rawUsername : username
    const currentEmail = typeof rawEmail === 'string' ? rawEmail : email
    const currentPassword = typeof rawPassword === 'string' ? rawPassword : password
    const currentConfirmPassword =
      typeof rawConfirmPassword === 'string' ? rawConfirmPassword : confirmPassword
    if (currentUsername !== username) setUsername(currentUsername)
    if (currentEmail !== email) setEmail(currentEmail)
    if (currentPassword !== password) setPassword(currentPassword)
    if (currentConfirmPassword !== confirmPassword) setConfirmPassword(currentConfirmPassword)

    const next = {
      username: validateUsername(currentUsername),
      email: validateEmail(currentEmail),
      password: validatePassword(currentPassword),
      confirmPassword: validatePasswordConfirmation(currentPassword, currentConfirmPassword)
    }
    setErrors(next)
    setFormError('')
    if (next.username || next.email || next.password || next.confirmPassword) return

    setSubmitting(true)
    try {
      const result = await authService.signUpWithEmail({
        email: currentEmail,
        password: currentPassword,
        username: currentUsername
      })
      if (!result.ok) {
        setFormError(result.error.message)
        return
      }
      if (result.data?.needsEmailConfirmation) {
        setConfirmationEmail(normalizeEmail(currentEmail))
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (confirmationEmail) {
    return (
      <Card variant="authGlass" className="w-full p-6 sm:p-8 space-y-6 text-center">
        <div className="flex justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-300">
            <MailCheck className="h-7 w-7" aria-hidden="true" />
          </div>
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-extrabold text-[#F8FAFC]">Check your email</h1>
          <p className="text-sm leading-relaxed text-[#A1A1AA]">
            We sent a confirmation link to{' '}
            <span className="font-semibold text-[#F8FAFC]">{confirmationEmail}</span>. Your account is
            not active until you confirm your email address.
          </p>
        </div>
        <Button asChild variant="secondary" size="lg" className="w-full">
          <Link to={ROUTES.LOGIN}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to sign in</span>
          </Link>
        </Button>
      </Card>
    )
  }

  return (
    <Card variant="authGlass" className="w-full p-6 sm:p-8 space-y-6">
      <div className="space-y-2 text-center">
        <div className="flex justify-center">
          <WatchioLogo variant="icon" size="lg" />
        </div>
        <h1 className="text-2xl font-extrabold text-[#F8FAFC]">Create your {BRAND.name} account</h1>
        <p className="text-xs text-[#A1A1AA]">{BRAND.tagline}</p>
      </div>

      {urlMessage && <AuthNotice tone="error">{urlMessage}</AuthNotice>}
      {formError && <AuthNotice tone="error">{formError}</AuthNotice>}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <FormField
          id="signup-username"
          label="Username"
          required
          description="2–32 letters, numbers, dots, underscores, hyphens. If it's taken we'll add a short suffix."
          error={errors.username}
        >
          <Input
            id="signup-username"
            name="username"
            value={username}
            error={Boolean(errors.username)}
            disabled={busy}
            onChange={(e) => {
              setUsername(e.target.value)
              setErrors((p) => ({ ...p, username: '' }))
            }}
            placeholder="alex_vance"
            autoComplete="username"
          />
        </FormField>

        <FormField id="signup-email" label="Email address" required error={errors.email}>
          <Input
            id="signup-email"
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

        <FormField id="signup-password" label="Password" required error={errors.password}>
          <PasswordInput
            id="signup-password"
            name="password"
            value={password}
            error={Boolean(errors.password)}
            disabled={busy}
            onChange={(e) => {
              setPassword(e.target.value)
              setErrors((p) => ({ ...p, password: '' }))
            }}
            placeholder="Create a secure password"
            autoComplete="new-password"
          />
          <PasswordStrength password={password} />
        </FormField>

        <FormField
          id="signup-confirm-password"
          label="Confirm password"
          required
          error={errors.confirmPassword}
        >
          <PasswordInput
            id="signup-confirm-password"
            name="confirmPassword"
            value={confirmPassword}
            error={Boolean(errors.confirmPassword)}
            disabled={busy}
            onChange={(e) => {
              setConfirmPassword(e.target.value)
              setErrors((p) => ({ ...p, confirmPassword: '' }))
            }}
            placeholder="Re-enter your password"
            autoComplete="new-password"
          />
        </FormField>

        <Button type="submit" variant="brand" size="lg" className="w-full" isLoading={submitting} disabled={busy}>
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          <span>Create account</span>
        </Button>
      </form>

      <p className="text-center text-xs text-[#A1A1AA]">
        Already have an account?{' '}
        <Link to={ROUTES.LOGIN} className="font-semibold text-[#38BDF8] hover:underline">
          Sign in
        </Link>
      </p>
    </Card>
  )
}
