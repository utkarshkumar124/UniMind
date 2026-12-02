import type { User } from '@supabase/supabase-js'
import { supabase, isSupabaseConfigured, getSupabaseAuthSettings } from './supabase'
import { apiUrl } from './api'
import { saveUserSettings, getUserSettings } from './storage'
import type { AuthUser } from './types'

const TOKEN_KEY = 'unimind_auth_token'
const USER_KEY = 'unimind_auth_user'
const PROVIDER_KEY = 'unimind_auth_provider'

type AuthProvider = 'supabase' | 'backend'

function emitAuthChange(): void {
  window.dispatchEvent(new CustomEvent('unimind:auth_updated'))
}

function mapSupabaseUser(u: User): AuthUser {
  const meta = (u.user_metadata || {}) as Record<string, any>
  const emailName = u.email ? u.email.split('@')[0] : 'Student'
  return {
    user_id: u.id,
    full_name: String(meta.full_name || meta.name || emailName),
    email: u.email || '',
    registration_no: String(meta.registration_no || ''),
    created_at: u.created_at || new Date().toISOString(),
  }
}

export function getStoredAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function getStoredAuthUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? (JSON.parse(raw) as AuthUser) : null
  } catch {
    return null
  }
}

function getStoredAuthProvider(): AuthProvider | null {
  try {
    const val = localStorage.getItem(PROVIDER_KEY)
    return val === 'supabase' || val === 'backend' ? val : null
  } catch {
    return null
  }
}

function persistAuthSession(user: AuthUser, token: string, provider: AuthProvider): void {
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_KEY, JSON.stringify(user))
  localStorage.setItem(PROVIDER_KEY, provider)
  saveUserSettings({ displayName: user.full_name })
  emitAuthChange()
}

function clearAuthSession(): void {
  const previous = getStoredAuthUser()
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  localStorage.removeItem(PROVIDER_KEY)
  if (previous && getUserSettings().displayName === previous.full_name) {
    saveUserSettings({ displayName: 'Guest Student' })
  }
  emitAuthChange()
}

function isSupabaseTransportError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { name?: string; message?: string; status?: number }
  if (e.name === 'AuthRetryableFetchError') return true
  if (typeof e.status === 'number' && (e.status === 0 || e.status >= 500)) return true
  const msg = String(e.message || '').toLowerCase()
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('fetch failed') ||
    msg.includes('abort') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('temporarily unreachable') ||
    msg.includes('temporarily unavailable')
  )
}

function formatSupabaseError(err: unknown, fallback: string): string {
  const raw = String((err as { message?: string } | null)?.message || '').trim()
  const lower = raw.toLowerCase()
  if (!raw || lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'Unable to reach the authentication server right now. Please try again in a moment.'
  }
  if (lower.includes('invalid login credentials')) {
    return 'Invalid email or password.'
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address via the verification link in your inbox (check Spam too) before signing in.'
  }
  if (lower.includes('user already registered')) {
    return 'An account with this email already exists. Try signing in instead.'
  }
  if (lower.includes('rate limit') || lower.includes('over_email_send_rate_limit')) {
    return 'Too many verification emails were sent recently. Please wait a few minutes and try again.'
  }
  return raw || fallback
}

async function parseAuthError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json()
    if (typeof data?.detail === 'string') return data.detail
    if (Array.isArray(data?.detail) && data.detail[0]?.msg) return data.detail[0].msg
  } catch {
    // Ignore parse failure
  }
  return `${fallback} (HTTP ${res.status})`
}

async function backendLogin(email: string, password: string): Promise<AuthUser> {
  const res = await fetch(apiUrl('/api/v1/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!res.ok) {
    throw new Error(await parseAuthError(res, 'Sign in failed'))
  }
  const data = await res.json()
  persistAuthSession(data.user, data.access_token, 'backend')
  return data.user
}

async function backendRegister(params: {
  fullName: string
  email: string
  password: string
  registrationNo?: string
}): Promise<RegisterResult> {
  const res = await fetch(apiUrl('/api/v1/auth/register'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: params.fullName,
      email: params.email,
      password: params.password,
      registration_no: params.registrationNo || '',
    }),
  })
  if (!res.ok) {
    throw new Error(await parseAuthError(res, 'Registration failed'))
  }
  const data = await res.json()
  persistAuthSession(data.user, data.access_token, 'backend')
  return { user: data.user, requiresEmailConfirmation: false }
}

async function backendForgotPassword(email: string): Promise<ForgotPasswordResult> {
  const res = await fetch(apiUrl('/api/v1/auth/forgot-password'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  if (!res.ok) {
    throw new Error(await parseAuthError(res, 'Could not generate reset code'))
  }
  const data = await res.json()
  return {
    viaSupabaseEmail: false,
    message: data.message,
    devResetCode: data.dev_reset_code ?? undefined,
    expiresInMinutes: data.expires_in_minutes ?? 15,
  }
}

async function backendSyncSession(): Promise<AuthUser | null> {
  const token = getStoredAuthToken()
  if (!token) return null
  try {
    const res = await fetch(apiUrl('/api/v1/auth/me'), {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) {
      clearAuthSession()
      return null
    }
    const user = (await res.json()) as AuthUser
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    emitAuthChange()
    return user
  } catch {
    return getStoredAuthUser()
  }
}

export interface RegisterResult {
  user: AuthUser | null
  requiresEmailConfirmation: boolean
  message?: string
}

export interface ForgotPasswordResult {
  message: string
  viaSupabaseEmail: boolean
  devResetCode?: string
  expiresInMinutes: number
}

export const authService = {
  isUsingSupabase(): boolean {
    return isSupabaseConfigured && supabase !== null
  },

  async login(email: string, password: string): Promise<AuthUser> {
    if (supabase) {
      try {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password })
        if (!error && data.user && data.session) {
          const mapped = mapSupabaseUser(data.user)
          persistAuthSession(mapped, data.session.access_token, 'supabase')
          return mapped
        }
        if (error && !isSupabaseTransportError(error)) {
          throw new Error(formatSupabaseError(error, 'Sign in failed.'))
        }
      } catch (err) {
        if (!isSupabaseTransportError(err)) {
          throw err instanceof Error ? err : new Error('Sign in failed.')
        }
      }
    }

    return backendLogin(email, password)
  },

  async signInWithGoogle(): Promise<void> {
    if (!supabase) {
      throw new Error(
        'Google Sign-In requires Supabase configuration in frontend/.env.local.'
      )
    }

    const settingsJson = await getSupabaseAuthSettings()
    if (settingsJson?.external && settingsJson.external.google === false) {
      throw new Error(
        'Google provider is disabled in your Supabase project. Enable Google under Authentication -> Providers -> Google in Supabase Dashboard.'
      )
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/`,
      },
    })
    if (error) {
      throw new Error(formatSupabaseError(error, 'Google Sign-In failed.'))
    }
  },

  async register(params: {
    fullName: string
    email: string
    password: string
    registrationNo?: string
  }): Promise<RegisterResult> {
    if (supabase) {
      try {
        const { data, error } = await supabase.auth.signUp({
          email: params.email,
          password: params.password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth?mode=signin`,
            data: {
              full_name: params.fullName,
              registration_no: params.registrationNo || '',
            },
          },
        })
        if (!error) {
          if (data.user && data.session) {
            const mapped = mapSupabaseUser(data.user)
            persistAuthSession(mapped, data.session.access_token, 'supabase')
            return { user: mapped, requiresEmailConfirmation: false }
          }
          if (Array.isArray(data.user?.identities) && data.user.identities.length === 0) {
            throw new Error(
              'An account with this email may already exist. Try signing in or resetting your password.'
            )
          }
          return {
            user: data.user ? mapSupabaseUser(data.user) : null,
            requiresEmailConfirmation: true,
            message:
              'Verification email sent! Check your inbox (and Spam) to confirm your account before signing in.',
          }
        }
        if (!isSupabaseTransportError(error)) {
          throw new Error(formatSupabaseError(error, 'Registration failed.'))
        }
      } catch (err) {
        if (!isSupabaseTransportError(err)) {
          throw err instanceof Error ? err : new Error('Registration failed.')
        }
      }
    }

    return backendRegister(params)
  },

  async requestPasswordReset(email: string): Promise<ForgotPasswordResult> {
    if (supabase) {
      try {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth?mode=reset`,
        })
        if (!error) {
          return {
            viaSupabaseEmail: true,
            message: 'Password reset link sent to your email! Open the link in your inbox to set a new password.',
            expiresInMinutes: 60,
          }
        }
        if (!isSupabaseTransportError(error)) {
          throw new Error(formatSupabaseError(error, 'Could not start password reset.'))
        }
      } catch (err) {
        if (!isSupabaseTransportError(err)) {
          throw err instanceof Error ? err : new Error('Could not start password reset.')
        }
      }
    }

    return backendForgotPassword(email)
  },

  async updateSupabasePassword(newPassword: string): Promise<string> {
    if (!supabase) {
      throw new Error('Supabase is not configured.')
    }
    const { data, error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) {
      throw new Error(formatSupabaseError(error, 'Could not update password.'))
    }
    if (data.user) {
      const { data: sess } = await supabase.auth.getSession()
      if (sess.session) {
        persistAuthSession(mapSupabaseUser(data.user), sess.session.access_token, 'supabase')
      }
    }
    return 'Password updated successfully.'
  },

  async resetPassword(params: {
    email: string
    resetCode: string
    newPassword: string
  }): Promise<string> {
    const res = await fetch(apiUrl('/api/v1/auth/reset-password'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: params.email,
        reset_code: params.resetCode,
        new_password: params.newPassword,
      }),
    })
    if (!res.ok) {
      throw new Error(await parseAuthError(res, 'Password reset failed'))
    }
    const data = await res.json()
    return data.message || 'Password updated successfully.'
  },

  async signOut(): Promise<void> {
    const token = getStoredAuthToken()
    const provider = getStoredAuthProvider()
    clearAuthSession()
    if (supabase && provider !== 'backend') {
      await supabase.auth.signOut().catch(() => {})
    }
    if (!token || provider === 'supabase') return
    try {
      await fetch(apiUrl('/api/v1/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
    } catch {
      // Local session already cleared
    }
  },

  async syncSession(): Promise<AuthUser | null> {
    const provider = getStoredAuthProvider()
    if (provider === 'backend') {
      return backendSyncSession()
    }

    if (supabase) {
      const { data } = await supabase.auth.getSession()
      if (data.session?.user) {
        const mapped = mapSupabaseUser(data.session.user)
        persistAuthSession(mapped, data.session.access_token, 'supabase')
        return mapped
      }
      if (getStoredAuthToken() && provider === null) {
        return backendSyncSession()
      }
      clearAuthSession()
      return null
    }

    return backendSyncSession()
  },

  subscribeSupabaseEvents(onRecovery: () => void, onSignedIn?: () => void): () => void {
    if (!supabase) return () => {}
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        onRecovery()
      } else if (session?.user && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED')) {
        persistAuthSession(mapSupabaseUser(session.user), session.access_token, 'supabase')
        if (event === 'SIGNED_IN') {
          onSignedIn?.()
        }
      } else if (event === 'SIGNED_OUT') {
        clearAuthSession()
      }
    })
    return () => data.subscription.unsubscribe()
  },
}
