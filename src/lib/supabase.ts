import { Capacitor } from '@capacitor/core'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { env } from './env'

/**
 * Supabase client (typed against the generated Database schema), or `null`
 * when the env vars are absent (local dev before the cloud project exists).
 * UI must handle the null case with a clear "Supabase not configured" state —
 * never crash.
 */
export const supabase: SupabaseClient<Database> | null =
  env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY
    ? createClient<Database>(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
        auth: {
          // In the phone app, sign-in comes back through a link any other app
          // could also claim. PKCE makes that link useless without the secret
          // kept here.
          flowType: Capacitor.isNativePlatform() ? 'pkce' : 'implicit',
        },
      })
    : null

export const isSupabaseConfigured = supabase !== null
