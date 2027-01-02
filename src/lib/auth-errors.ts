/** Turns a sign-in server's error into something a person can act on. */
import { SUPPORT_EMAIL } from './account'

const MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password don't match. Try again, or reset your password.",
  email_not_confirmed: 'Confirm your email first. Look for our message in your inbox or spam.',
  user_already_exists: 'You already have an account with that email. Sign in instead.',
  email_exists: 'You already have an account with that email. Sign in instead.',
  weak_password: 'That password is too easy to guess. Use a longer one.',
  same_password: "That's your current password. Choose a new one.",
  email_address_invalid: "That email address doesn't look right. Check it and try again.",
  validation_failed: "That email address doesn't look right. Check it and try again.",
  over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
  over_email_send_rate_limit: "We've sent too many emails just now. Wait an hour, then try again.",
  session_not_found: 'That link has expired. Ask for a new one.',
  session_expired: 'That link has expired. Ask for a new one.',
}

const OFFLINE = "We couldn't reach the server. Check your connection and try again."

export function authErrorMessage(error: unknown): string {
  const { code, name, status } = (error ?? {}) as { code?: string; name?: string; status?: number }
  if (code && code in MESSAGES) return MESSAGES[code]
  if (name === 'AuthSessionMissingError') return MESSAGES.session_expired
  if (name === 'AuthRetryableFetchError' || status === 0 || error instanceof TypeError) return OFFLINE
  return `Something went wrong on our side. Try again, or email ${SUPPORT_EMAIL}.`
}
