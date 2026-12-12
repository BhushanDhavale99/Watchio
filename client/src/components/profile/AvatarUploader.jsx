import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { AVATAR_ACCEPT, processAvatarFile } from '@/lib/avatarImage'
import { avatarService, cleanupPreviousAvatar } from '@/services/avatarService'

const PHASE_LABEL = { processing: 'Preparing…', uploading: 'Uploading…', saving: 'Saving…' }

/**
 * Upload flow: validate + resize in the browser -> upload to avatars/<uid>/<unique file> ->
 * PATCH /profile avatar_url (only AFTER the upload succeeded) -> delete the previous own file.
 * A failed profile update removes the file that was just uploaded, so nothing is orphaned.
 */
export function AvatarUploader({ profile, userId, disabled = false, onBusyChange, onSaved }) {
  const { user, updateProfile } = useAuth()
  const inputRef = useRef(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const currentUserIdRef = useRef(user?.id || null)
  currentUserIdRef.current = user?.id || null
  const opIdRef = useRef(0)
  const prevUserIdRef = useRef(userId)
  const [phase, setPhase] = useState('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (prevUserIdRef.current === userId) return
    prevUserIdRef.current = userId
    opIdRef.current += 1
    const wasBusy = busyRef.current
    busyRef.current = false
    setPhase('idle')
    setError('')
    if (wasBusy) onBusyChange?.(false)
  }, [userId, onBusyChange])

  const enter = (next) => {
    if (mountedRef.current) setPhase(next)
    if (mountedRef.current) onBusyChange?.(next !== 'idle')
  }

  async function handleFile(event) {
    const file = event.target.files?.[0]
    event.target.value = '' // lets the user pick the same file again after an error
    if (!file || busyRef.current || disabled || !userId || currentUserIdRef.current !== userId) return

    const ownerId = userId
    const opId = ++opIdRef.current
    const isCurrentOperation = () =>
      mountedRef.current && currentUserIdRef.current === ownerId && opIdRef.current === opId

    busyRef.current = true
    setError('')
    const previousUrl = profile?.avatar_url || null
    let uploaded = null
    try {
      enter('processing')
      const processed = await processAvatarFile(file)
      if (!isCurrentOperation()) {
        throw Object.assign(new Error('Your session changed. Please try uploading again.'), { code: 'session_changed' })
      }
      enter('uploading')
      uploaded = await avatarService.upload(ownerId, processed.blob, processed)
      if (!isCurrentOperation()) {
        await avatarService.removePath(ownerId, uploaded.path)
        uploaded = null
        throw Object.assign(new Error('Your session changed. Please try uploading again.'), { code: 'session_changed' })
      }
      enter('saving')
      await updateProfile({ avatar_url: uploaded.publicUrl })
      if (!isCurrentOperation()) {
        // The profile write belongs to the original user. Do not run UI callbacks after unmount/account switch.
        return
      }
      onSaved?.(uploaded.publicUrl)
      toast.success('Avatar updated.')
      const cleanup = await cleanupPreviousAvatar(previousUrl, uploaded.publicUrl, ownerId, avatarService)
      if (cleanup.attempted && !cleanup.deleted) console.warn('Watchio: previous avatar cleanup failed.')
    } catch (err) {
      // The server answered with an error => the profile still points at the old image: remove the new file.
      // (No HTTP status means we can't tell whether it was saved, so we keep the file rather than risk a dead link.)
      if (uploaded && typeof err?.status === 'number' && isCurrentOperation()) {
        void avatarService.removePath(ownerId, uploaded.path)
      }
      if (isCurrentOperation()) {
        setError(err?.message || "We couldn't update your avatar. Please try again.")
      }
    } finally {
      if (currentUserIdRef.current === ownerId && opIdRef.current === opId) {
        busyRef.current = false
        enter('idle')
      }
    }
  }

  const working = phase !== 'idle'
  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept={AVATAR_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose avatar image"
        data-testid="avatar-file-input"
        onChange={handleFile}
        disabled={disabled || working}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        isLoading={working}
        disabled={disabled || working || !userId}
        onClick={() => inputRef.current?.click()}
      >
        {!working && <Camera className="h-3.5 w-3.5" aria-hidden="true" />}
        <span>{working ? PHASE_LABEL[phase] : 'Upload photo'}</span>
      </Button>
      <p className="text-xs text-[#9CA3AF]">JPEG, PNG or WebP up to 5 MB. We crop and resize it to a 256×256 square.</p>
      <p role="status" aria-live="polite" className="sr-only">
        {working ? PHASE_LABEL[phase] : ''}
      </p>
      {error && (
        <p role="alert" className="text-xs font-medium text-red-300">
          {error}
        </p>
      )}
    </div>
  )
}
