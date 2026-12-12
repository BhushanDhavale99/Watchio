import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { KeyRound, ArrowLeft, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { WatchioLogo } from '@/components/common/WatchioLogo'
import { Card } from '@/components/ui/card'
import { FormField, PasswordInput } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { AuthNotice } from '@/components/auth/AuthNotice'
import { PasswordStrength } from '@/components/auth/PasswordStrength'
import { useAuth } from '@/hooks/useAuth'
import { authService } from '@/services/authService'
import { mapAuthError } from '@/lib/auth/authErrors'
import { validatePassword, validatePasswordConfirmation } from '@/lib/auth/validation'
import { BRAND, ROUTES } from '@/config/constants'

export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const { status, isRecovery, urlError, finishRecovery } = useAuth()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [leaving, setLeaving] = useState('') // '' | 'updated' | 'cancelled'

  const hasValidRecoverySession = status === 'authenticated' && isRecovery

  if (leaving) {
    return (
      <Card variant="authGlass" className="w-full p-6 sm:p-8 space-y-4 text-center">
        <div className="flex justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-300">
            <KeyRound className="h-7 w-7" aria-hidden="true" />
          </div>
        </div>
        <p role="status" className="text-sm font-medium leading-relaxed text-[#F8FAFC]">
          {leaving === 'updated'
            ? 'Password updated. Redirecting to sign in…'
            : 'Signing you out…'}
        </p>
      </Card>
    )
  }

  if (!hasValidRecoverySession) {
    const expiredMessage = urlError
      ? mapAuthError({ code: urlError.code, message: urlError.description }).message
      : mapAuthError({ code: 'otp_expired' }).message

    return (
      <Card variant="authGlass" className="w-full p-6 sm:p-8 space-y-6 text-center">
        <div className="flex justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/15 text-amber-300">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </div>
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-extrabold text-[#F8FAFC]">Invalid or expired reset link</h1>
          <p className="text-sm leading-relaxed text-[#A1A1AA]">{expiredMessage}</p>
        </div>
        <div className="space-y-3">
          <Button asChild variant="brand" size="lg" className="w-full">
            <Link to={ROUTES.FORGOT_PASSWORD}>Request a new reset link</Link>
          </Button>
          <div className="text-xs text-[#A1A1AA]">
            <Link to={ROUTES.LOGIN} className="inline-flex items-center gap-1 hover:text-[#F8FAFC] transition-colors">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to sign in</span>
            </Link>
          </div>
        </div>
      </Card>
    )
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (submitting) return

    const next = {
      password: validatePassword(password),
      confirmPassword: validatePasswordConfirmation(password, confirmPassword)
    }
    setErrors(next)
    setFormError('')
    if (next.password || next.confirmPassword) return

    setSubmitting(true)
    try {
      const result = await authService.updatePassword(password)
      if (!result.ok) {
        setFormError(result.error.message)
        return
      }
      setLeaving('updated')
      toast.success('Password updated. Please sign in with your new password.')
      await finishRecovery()
      navigate(ROUTES.LOGIN, { replace: true })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCancel() {
    if (submitting || leaving) return
    setLeaving('cancelled')
    await finishRecovery()
    navigate(ROUTES.LOGIN, { replace: true })
  }

  return (
    <Card variant="authGlass" className="w-full p-6 sm:p-8 space-y-6">
      <div className="space-y-2 text-center">
        <div className="flex justify-center">
          <WatchioLogo variant="icon" size="lg" />
        </div>
        <h1 className="text-2xl font-extrabold text-[#F8FAFC]">Reset password</h1>
        <p className="text-xs text-[#A1A1AA]">
          Choose a new password for your {BRAND.name} account.
        </p>
      </div>

      {formError && <AuthNotice tone="error">{formError}</AuthNotice>}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <FormField id="reset-password" label="New password" required error={errors.password}>
          <PasswordInput
            id="reset-password"
            value={password}
            error={Boolean(errors.password)}
            disabled={submitting}
            onChange={(e) => {
              setPassword(e.target.value)
              setErrors((p) => ({ ...p, password: '' }))
            }}
            placeholder="Enter new password"
            autoComplete="new-password"
          />
          <PasswordStrength password={password} />
        </FormField>

        <FormField
          id="reset-confirm"
          label="Confirm new password"
          required
          error={errors.confirmPassword}
        >
          <PasswordInput
            id="reset-confirm"
            value={confirmPassword}
            error={Boolean(errors.confirmPassword)}
            disabled={submitting}
            onChange={(e) => {
              setConfirmPassword(e.target.value)
              setErrors((p) => ({ ...p, confirmPassword: '' }))
            }}
            placeholder="Re-enter new password"
            autoComplete="new-password"
          />
        </FormField>

        <Button
          type="submit"
          variant="brand"
          size="lg"
          className="w-full"
          isLoading={submitting}
          disabled={submitting || Boolean(leaving)}
        >
          <KeyRound className="h-4 w-4" aria-hidden="true" />
          <span>Update password</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full"
          onClick={handleCancel}
          disabled={submitting || Boolean(leaving)}
        >
          Cancel and sign out
        </Button>
      </form>
    </Card>
  )
}
