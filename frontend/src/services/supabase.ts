import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { apiUrl } from './api'

export const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '')
  .trim()
  .replace(/\/+$/, '')
export const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your-project-ref') &&
    !supabaseAnonKey.includes('your-supabase-anon')
)

const DIRECT_TIMEOUT_MS = 10_000
const PROXY_TIMEOUT_MS = 25_000

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController()
  const parentSignal = init.signal
  const onParentAbort = () => controller.abort()
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort()
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true })
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
    parentSignal?.removeEventListener('abort', onParentAbort)
  }
}

export async function resilientSupabaseFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url

  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase()
  const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined)
  let body = init?.body
  if (body === undefined && input instanceof Request && method !== 'GET' && method !== 'HEAD') {
    body = await input.clone().arrayBuffer()
  }
  const requestInit: RequestInit = { ...init, method, headers, body }

  const authPrefix = `${supabaseUrl}/auth/v1/`
  const proxyUrl =
    supabaseUrl && rawUrl.startsWith(authPrefix)
      ? apiUrl(`/api/v1/auth/supabase/${rawUrl.slice(authPrefix.length)}`)
      : null

  try {
    const directRes = await fetchWithTimeout(rawUrl, requestInit, DIRECT_TIMEOUT_MS)
    if (!proxyUrl || directRes.status < 520) {
      return directRes
    }
  } catch (err) {
    if (!proxyUrl) throw err
  }

  return fetchWithTimeout(proxyUrl!, requestInit, PROXY_TIMEOUT_MS)
}

export interface SupabaseAuthSettings {
  disable_signup?: boolean
  mailer_autoconfirm?: boolean
  external?: Record<string, boolean>
}

let cachedAuthSettings: SupabaseAuthSettings | null = null
let cachedAuthSettingsAt = 0

export async function getSupabaseAuthSettings(): Promise<SupabaseAuthSettings | null> {
  if (!isSupabaseConfigured) return null
  if (cachedAuthSettings && Date.now() - cachedAuthSettingsAt < 60_000) {
    return cachedAuthSettings
  }
  try {
    const res = await resilientSupabaseFetch(`${supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: supabaseAnonKey },
    })
    if (!res.ok) return null
    cachedAuthSettings = (await res.json()) as SupabaseAuthSettings
    cachedAuthSettingsAt = Date.now()
    return cachedAuthSettings
  } catch {
    return null
  }
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        fetch: resilientSupabaseFetch,
      },
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null
