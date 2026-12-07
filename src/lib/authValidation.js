// Supabase projects may use different email OTP lengths. Keep the form compatible
// without weakening verification: the server still validates the actual token.
export const MIN_EMAIL_OTP_LENGTH = 6;
export const MAX_EMAIL_OTP_LENGTH = 10;
export const MIN_ADMIN_PASSWORD_LENGTH = 12;

export function normalizeEmailOtp(value) {
  return String(value ?? '').replace(/\D/g, '').slice(0, MAX_EMAIL_OTP_LENGTH);
}

export function isEmailOtp(value) {
  return new RegExp(`^\\d{${MIN_EMAIL_OTP_LENGTH},${MAX_EMAIL_OTP_LENGTH}}$`).test(value);
}

// Guest lookup is an OTP sign-in, so it can arrive as the Magic Link email
// (default) or the Confirm signup email for a first-time address. Supabase's
// `/verify` endpoint wants the matching type, so try the primary type first and
// fall back only on a rejection. Both attempts use the same single-use token,
// and a consumed token cannot be replayed, so this is not a downgrade.
const GUEST_OTP_TYPES = ['email', 'signup'];

export async function verifyGuestOtp(client, { email, code, types = GUEST_OTP_TYPES }) {
  let last = null;
  for (const type of types) {
    const { data, error } = await client.auth.verifyOtp({ email, token: code, type });
    if (!error) return { data, type };
    last = error || last;
  }
  throw last || new Error('Invalid or expired verification code.');
}
