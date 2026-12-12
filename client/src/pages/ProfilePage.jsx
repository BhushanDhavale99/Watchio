import { useState } from 'react'
import { Link } from 'react-router-dom'
import { User, Bookmark, Settings, KeyRound, Trash2, RefreshCw, Pencil } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { toast } from 'sonner'
import { PageContainer } from '@/components/layout/PageContainer'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FormField, Input } from '@/components/ui/input'
import { UserAvatar } from '@/components/common/UserAvatar'
import { AuthNotice } from '@/components/auth/AuthNotice'
import { TopPicksSection } from '@/components/top-picks/TopPicksSection'
import { useAuth } from '@/hooks/useAuth'
import { useWatchlistCounts } from '@/hooks/useWatchlistCounts'
import { ProfileStats } from '@/components/profile/ProfileStats'
import { AvatarUploader } from '@/components/profile/AvatarUploader'
import { authService } from '@/services/authService'
import { avatarService, cleanupPreviousAvatar } from '@/services/avatarService'
import { getSafeAvatarSrc, validateUsername } from '@/lib/auth/validation'
import { ROUTES } from '@/config/constants'

function formatMemberSince(isoDate) {
  if (!isoDate) return '—'
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
}

export default function ProfilePage() {
  const { user, profile, profileStatus, profileError, reloadProfile, updateProfile } = useAuth()

  const [draftUsername, setDraftUsername] = useState(null)
  const [draftAvatarUrl, setDraftAvatarUrl] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [removingAvatar, setRemovingAvatar] = useState(false)
  const [sendingReset, setSendingReset] = useState(false)

  const currentUsername = profile?.username || ''
  const currentAvatarUrl = profile?.avatar_url || ''
  const usernameValue = draftUsername ?? currentUsername
  const avatarValue = draftAvatarUrl ?? currentAvatarUrl

  const previewProfile = {
    username: usernameValue || currentUsername || '?',
    avatar_url: avatarValue
  }

  // Exact per-status counts straight from the database (never hardcoded; zero only when confirmed).
  const counts = useWatchlistCounts()
  const reducedMotion = Boolean(useReducedMotion())
  const [uploading, setUploading] = useState(false)

  function goToSettings(focusUsername) {
    const section = document.getElementById('settings')
    section?.scrollIntoView?.({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
    if (focusUsername) document.getElementById('settings-username')?.focus({ preventScroll: true })
  }

  const busy = saving || removingAvatar || sendingReset || uploading

  async function handleSaveSettings(e) {
    e.preventDefault()
    if (busy || !profile) return

    const nextUsername = usernameValue.trim()
    const rawAvatar = avatarValue.trim()
    const nextAvatar = rawAvatar ? getSafeAvatarSrc(rawAvatar) : null

    const errors = {
      username: validateUsername(nextUsername),
      avatar_url: rawAvatar && !nextAvatar ? 'Enter a valid https:// image URL (500 characters max).' : ''
    }
    setFieldErrors(errors)
    setFormError('')
    if (errors.username || errors.avatar_url) return

    const updates = {}
    if (nextUsername !== currentUsername) updates.username = nextUsername
    if ((nextAvatar ?? null) !== (profile.avatar_url ?? null)) updates.avatar_url = nextAvatar

    if (Object.keys(updates).length === 0) {
      toast.info('No changes to save.')
      return
    }

    setSaving(true)
    const ownerId = user?.id
    const previousAvatarUrl = profile.avatar_url || null
    try {
      await updateProfile(updates)
      if (Object.prototype.hasOwnProperty.call(updates, 'avatar_url')) {
        const cleanup = await cleanupPreviousAvatar(previousAvatarUrl, nextAvatar, ownerId, avatarService)
        if (cleanup.attempted && !cleanup.deleted) console.warn('Watchio: previous avatar cleanup failed.')
      }
      setDraftUsername(null)
      setDraftAvatarUrl(null)
      toast.success('Profile updated.')
    } catch (err) {
      if (err?.status === 409) {
        setFormError('Username is already taken.')
      } else {
        setFormError(err?.message || 'Could not update profile.')
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleRemoveAvatar() {
    if (busy) return
    setFieldErrors((p) => ({ ...p, avatar_url: '' }))
    setFormError('')

    if (!profile?.avatar_url) {
      setDraftAvatarUrl('')
      return
    }

    setRemovingAvatar(true)
    const ownerId = user?.id
    const previousAvatarUrl = profile.avatar_url || null
    try {
      await updateProfile({ avatar_url: null })
      const cleanup = await cleanupPreviousAvatar(previousAvatarUrl, null, ownerId, avatarService)
      if (cleanup.attempted && !cleanup.deleted) console.warn('Watchio: previous avatar cleanup failed.')
      setDraftAvatarUrl(null)
      toast.success('Avatar removed.')
    } catch (err) {
      setFormError(err?.message || 'Could not remove avatar.')
    } finally {
      setRemovingAvatar(false)
    }
  }

  async function handleSendPasswordReset() {
    if (busy || !user?.email) return
    setFormError('')
    setSendingReset(true)
    try {
      const result = await authService.requestPasswordReset(user.email)
      if (!result.ok) {
        setFormError(result.error.message)
        return
      }
      toast.success('Reset link sent', {
        description: `Check ${user.email} for your password reset link.`
      })
    } catch (err) {
      setFormError(err?.message || "We couldn't send a reset link right now.")
    } finally {
      setSendingReset(false)
    }
  }

  return (
    <PageContainer className="py-10 sm:py-14 space-y-10">
      {/* 1. User Avatar & Username Header */}
      <Card variant="elevated" className="p-6 sm:p-8">
        <div className="flex flex-col items-center gap-6 text-center sm:flex-row sm:items-start sm:text-left">
          <UserAvatar profile={profile} size="lg" />

          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <Badge variant="primary">
                <User className="h-3 w-3" aria-hidden="true" />
                <span>{currentUsername ? `@${currentUsername}` : 'Account'}</span>
              </Badge>
              <span className="text-xs text-[#9CA3AF]">
                Member since {formatMemberSince(profile?.created_at)}
              </span>
            </div>

            <h1 className="text-2xl font-extrabold text-[#F8FAFC] sm:text-3xl">
              {currentUsername ? `@${currentUsername}` : 'Your Watchio Profile'}
            </h1>

            {user?.email && <p className="text-sm text-[#A1A1AA]">{user.email}</p>}

            {profileStatus === 'loading' && (
              <p className="text-xs text-[#9CA3AF]">Loading profile details...</p>
            )}
            {profileStatus === 'error' && (
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start pt-1">
                <span className="text-xs text-amber-300">
                  {profileError || "We couldn't load your profile."}
                </span>
                <Button type="button" variant="outline" size="sm" onClick={reloadProfile}>
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Retry</span>
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 sm:flex-col sm:items-stretch">
            <Button type="button" variant="primary" size="sm" onClick={() => goToSettings(true)} disabled={!profile}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit profile</span>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => goToSettings(false)}>
              <Settings className="h-3.5 w-3.5 text-[#8B5CF6]" aria-hidden="true" />
              <span>Account settings</span>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link to={ROUTES.WATCHLIST}>
                <Bookmark className="h-3.5 w-3.5 text-[#8B5CF6]" aria-hidden="true" />
                <span>Open Watchlist</span>
              </Link>
            </Button>
          </div>
        </div>
      </Card>

      {/* 2. Combined Top 3 Picks (Movies & TV Series) */}
      <TopPicksSection />

      {/* 3. Watchlist Summary (exact database counts) */}
      <ProfileStats status={counts.status} data={counts.data} onRetry={counts.reload} />

      {/* 4. Real Account Settings */}
      <section id="settings" aria-label="Account Settings" className="space-y-4">
        <div className="flex items-center gap-2">
          <Settings className="h-5 w-5 text-[#8B5CF6]" aria-hidden="true" />
          <h2 className="text-xl font-bold text-[#F8FAFC]">Account Settings</h2>
        </div>

        <Card className="p-6 space-y-5">
          {formError && <AuthNotice tone="error">{formError}</AuthNotice>}

          <form onSubmit={handleSaveSettings} className="space-y-5" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                id="settings-username"
                label="Username"
                required
                description="2–32 letters, numbers, dots, underscores, or hyphens."
                error={fieldErrors.username}
              >
                <Input
                  id="settings-username"
                  value={usernameValue}
                  error={Boolean(fieldErrors.username)}
                  disabled={busy || !profile}
                  onChange={(e) => {
                    setDraftUsername(e.target.value)
                    setFieldErrors((p) => ({ ...p, username: '' }))
                  }}
                />
              </FormField>

              <div className="space-y-3 sm:col-span-2">
                <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                  <UserAvatar profile={previewProfile} size="lg" />
                  <AvatarUploader
                    profile={profile}
                    userId={user?.id}
                    disabled={saving || removingAvatar || sendingReset || !profile}
                    onBusyChange={setUploading}
                    onSaved={() => {
                      setDraftAvatarUrl(null)
                      setFieldErrors((p) => ({ ...p, avatar_url: '' }))
                      setFormError('')
                    }}
                  />
                </div>
                <FormField
                  id="settings-avatar-url"
                  label="Or use an image URL"
                  description="Optional https:// image URL (500 characters max)."
                  error={fieldErrors.avatar_url}
                >
                  <Input
                    id="settings-avatar-url"
                    type="url"
                    value={avatarValue}
                    error={Boolean(fieldErrors.avatar_url)}
                    disabled={busy || !profile}
                    placeholder="https://example.com/avatar.jpg"
                    onChange={(e) => {
                      setDraftAvatarUrl(e.target.value)
                      setFieldErrors((p) => ({ ...p, avatar_url: '' }))
                    }}
                  />
                </FormField>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSendPasswordReset}
                  isLoading={sendingReset}
                  disabled={busy || !user?.email}
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Change password</span>
                </Button>

                {(Boolean(profile?.avatar_url) || Boolean(avatarValue.trim())) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleRemoveAvatar}
                    isLoading={removingAvatar}
                    disabled={busy || !profile}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Remove avatar</span>
                  </Button>
                )}
              </div>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={saving}
                disabled={busy || !profile}
              >
                Save changes
              </Button>
            </div>
          </form>
        </Card>
      </section>
    </PageContainer>
  )
}
