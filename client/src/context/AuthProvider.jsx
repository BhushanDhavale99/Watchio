import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AuthContext } from '@/context/authContext'
import { INITIAL_AUTH_URL, isSupabaseConfigured, supabase } from '@/lib/supabase'
import { mapAuthError } from '@/lib/auth/authErrors'
import { authService } from '@/services/authService'
import { profileService } from '@/services/profile.service'
import { STORAGE_KEYS } from '@/config/constants'

function readRecoveryFlag() {
  try {
    return window.sessionStorage.getItem(STORAGE_KEYS.recovery) === '1'
  } catch {
    return false
  }
}

function writeRecoveryFlag() {
  try {
    window.sessionStorage.setItem(STORAGE_KEYS.recovery, '1')
  } catch {
    // Ignore storage failures
  }
}

function clearRecoveryFlag() {
  try {
    window.sessionStorage.removeItem(STORAGE_KEYS.recovery)
  } catch {
    // Ignore storage failures
  }
}

export function AuthProvider({ children }) {
  const configError = !isSupabaseConfigured

  const [session, setSession] = useState(null)
  const [status, setStatus] = useState(() => (configError ? 'unauthenticated' : 'loading'))
  const [isRecovery, setIsRecovery] = useState(() => {
    const fromUrl = Boolean(INITIAL_AUTH_URL.isRecoveryLink && !INITIAL_AUTH_URL.error)
    const active = fromUrl || readRecoveryFlag()
    if (fromUrl) writeRecoveryFlag()
    return active
  })
  const [profile, setProfile] = useState(null)
  const [profileStatus, setProfileStatus] = useState('idle')
  const [profileError, setProfileError] = useState('')
  const [urlError, setUrlError] = useState(() => INITIAL_AUTH_URL.error)
  const [reloadKey, setReloadKey] = useState(0)

  const manualSignOutRef = useRef(false)
  const hadSessionRef = useRef(false)

  // Single auth subscription + initial session hydration
  useEffect(() => {
    if (configError || !supabase) return undefined

    let cancelled = false

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (cancelled) return

      if (event === 'PASSWORD_RECOVERY') {
        writeRecoveryFlag()
        setIsRecovery(true)
      } else if (event === 'SIGNED_OUT' || !nextSession) {
        clearRecoveryFlag()
        setIsRecovery(false)
        if (event === 'SIGNED_OUT' && hadSessionRef.current && !manualSignOutRef.current) {
          toast.info('Your session ended. Please sign in again.')
        }
        manualSignOutRef.current = false
      }

      hadSessionRef.current = Boolean(nextSession)
      setSession(nextSession)
      setStatus(nextSession ? 'authenticated' : 'unauthenticated')
    })

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (cancelled) return

        if (error && INITIAL_AUTH_URL.hasAuthPayload) {
          const mapped = mapAuthError({ code: error.code, message: error.message })
          setUrlError({ code: mapped.code, description: mapped.message })
        }

        const currentSession = data?.session ?? null
        if (!currentSession) {
          clearRecoveryFlag()
          setIsRecovery(false)
        }

        hadSessionRef.current = Boolean(currentSession)
        setSession(currentSession)
        setStatus(currentSession ? 'authenticated' : 'unauthenticated')
      })
      .catch((err) => {
        if (cancelled) return
        if (INITIAL_AUTH_URL.hasAuthPayload) {
          const mapped = mapAuthError(err)
          setUrlError({ code: mapped.code, description: mapped.message })
        }
        clearRecoveryFlag()
        setIsRecovery(false)
        hadSessionRef.current = false
        setSession(null)
        setStatus('unauthenticated')
      })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [configError])

  // Defend bfcache back-button restore after logout
  useEffect(() => {
    if (configError || !supabase) return undefined

    let cancelled = false
    const onPageShow = (event) => {
      if (!event.persisted || !supabase) return
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (cancelled) return
          const currentSession = data?.session ?? null
          if (!currentSession) {
            clearRecoveryFlag()
            setIsRecovery(false)
            hadSessionRef.current = false
            setSession(null)
            setStatus('unauthenticated')
            setProfile(null)
            setProfileStatus('idle')
            setProfileError('')
          }
        })
        .catch(() => {})
    }

    window.addEventListener('pageshow', onPageShow)
    return () => {
      cancelled = true
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [configError])

  const user = session?.user ?? null
  const userId = user?.id ?? null

  // Fetch user profile whenever userId changes outside recovery mode
  useEffect(() => {
    if (!userId || isRecovery) {
      setProfile(null)
      setProfileStatus('idle')
      setProfileError('')
      return undefined
    }

    let cancelled = false
    setProfileStatus('loading')
    setProfileError('')

    profileService
      .getMyProfile()
      .then((row) => {
        if (cancelled) return
        setProfile(row)
        setProfileStatus('ready')
      })
      .catch((err) => {
        if (cancelled) return
        setProfile(null)
        setProfileStatus('error')
        setProfileError(err?.message || "We couldn't load your profile.")
      })

    return () => {
      cancelled = true
    }
  }, [userId, isRecovery, reloadKey])

  const clearUrlError = useCallback(() => setUrlError(null), [])
  const reloadProfile = useCallback(() => setReloadKey((k) => k + 1), [])

  const updateProfile = useCallback(async (updates) => {
    const updated = await profileService.updateMyProfile(updates)
    setProfile(updated)
    setProfileStatus('ready')
    setProfileError('')
    return updated
  }, [])

  const signOut = useCallback(async () => {
    manualSignOutRef.current = true
    const result = await authService.signOut()
    clearRecoveryFlag()
    hadSessionRef.current = false
    setIsRecovery(false)
    setSession(null)
    setStatus('unauthenticated')
    setProfile(null)
    setProfileStatus('idle')
    setProfileError('')

    if (result?.data?.remoteRevoked === false) {
      toast.info("Signed out on this device. We couldn't reach the server to revoke the session.")
    } else {
      toast.success('Signed out')
    }
    return result
  }, [])

  const finishRecovery = useCallback(async () => {
    manualSignOutRef.current = true
    await authService.signOut()
    clearRecoveryFlag()
    hadSessionRef.current = false
    setIsRecovery(false)
    setSession(null)
    setStatus('unauthenticated')
    setProfile(null)
    setProfileStatus('idle')
    setProfileError('')
  }, [])

  const value = useMemo(
    () => ({
      configError,
      status,
      isAuthenticated: status === 'authenticated',
      session,
      user,
      isRecovery,
      profile,
      profileStatus,
      profileError,
      urlError,
      clearUrlError,
      reloadProfile,
      updateProfile,
      signOut,
      finishRecovery
    }),
    [
      configError,
      status,
      session,
      user,
      isRecovery,
      profile,
      profileStatus,
      profileError,
      urlError,
      clearUrlError,
      reloadProfile,
      updateProfile,
      signOut,
      finishRecovery
    ]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
