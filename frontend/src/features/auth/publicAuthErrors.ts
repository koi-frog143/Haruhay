import { ApiError } from './registrationApi'

const messages: Record<string, string> = {
  ACCOUNT_EXISTS: 'Try signing in to apply with this email. If you need a new password, use Forgot password.',
  APPLICATION_EXISTS: 'You already applied to this property. Open Application status to see your next step.',
  DELIVERY_UNAVAILABLE: 'We could not send the verification email. Your details are still here. Please try again in a moment.',
  EMAIL_MISMATCH: 'Enter the same email you used to sign in.',
  EXPIRED_VERIFICATION: 'This verification link expired. Sign in and request a new link from Application status.',
  USED_VERIFICATION: 'This verification link was already used or replaced. Sign in to check your application status.',
  INVALID_VERIFICATION: 'This verification link is incomplete or invalid. Use the latest link in your inbox, or sign in to request a new one.',
  PROPERTY_UNAVAILABLE: 'This property is no longer accepting applications. Choose another property.',
  ROOM_CHANGED: 'The room terms changed while you were applying. Review the latest listing before submitting again.',
  ROOM_FULL: 'This room filled up while you were applying. Choose another available room.',
  ROOM_UNAVAILABLE: 'This room is no longer accepting applications. Choose another room.',
  ROOM_MISMATCH: 'Choose a room at the selected property.',
  STAFF_ACCOUNT: 'Sign out and use a resident email address to apply.',
  QUOTE_REQUIRED: 'Ask the property owner to confirm the monthly rent before applying.',
  PASSWORD: 'Use at least 12 characters. Shorten the password if it contains many symbols or emoji.',
}

export function publicAuthError(error: unknown, fallback: string, login = false) {
  if (error instanceof ApiError) {
    if (login && error.status === 401) return 'Email or password is incorrect. Check both and try again, or use Forgot password.'
    if (error.code && Object.hasOwn(messages, error.code)) return messages[error.code]
    if (error.status === 429) return 'Too many attempts. Wait a few minutes before trying again.'
    if (error.status === 403) return 'Your session could not be verified. Try again, or sign in from a new tab.'
    if (error.status < 500) return fallback
  }
  return 'Haruhay could not be reached. Check your connection and try again.'
}
