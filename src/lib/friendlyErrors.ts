import { extractErrorMessage } from './storage';

/**
 * Translates technical Supabase, network, or AI errors into calm, plain everyday
 * English with a clear next step for family members.
 */
export function toFriendlyErrorMessage(
  err: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Could not connect to the internet. Check your Wi-Fi or mobile data and try again.';
  }

  const raw = extractErrorMessage(err, '').trim();
  if (!raw) return fallback;

  if (/failed to fetch|networkerror|load failed|network request failed|err_network/i.test(raw)) {
    return 'Could not connect to the internet. Check your Wi-Fi or mobile data and try again.';
  }

  if (/429|resource_exhausted|rate limit|quota/i.test(raw)) {
    return 'Auto-fill hit Google’s free rate limit. Wait a few seconds and tap Retry, or type it yourself.';
  }

  if (/api_key_invalid|api key not valid|invalid api key/i.test(raw)) {
    return 'Your Gemini API key looks invalid. Check it in Settings → Auto-Fill with AI.';
  }

  if (/api key.*(expired|blocked|reported|leaked)|permission_denied|\(403\)/i.test(raw)) {
    return 'Your Gemini API key was blocked or lacks permission. Create a fresh key in Google AI Studio.';
  }

  if (/\(404\)|not found for api version|model.*not found/i.test(raw)) {
    return 'That AI model name wasn’t found. Switch to gemini-3.5-flash-lite in Settings → Auto-Fill with AI.';
  }

  if (/unable to process input image|unsupported mime|invalid argument/i.test(raw)) {
    return 'AI could not read this file format or photo. Try a clearer photo or fill it in yourself.';
  }

  if (/unreadable json|empty response|not an object/i.test(raw)) {
    return 'AI sent back an unreadable reply. Tap Retry or type the details yourself.';
  }

  if (/413|payload too large|file_size_limit|maximum allowed size/i.test(raw)) {
    return 'This file is too big (over 15 MB). Try taking photos of the pages instead.';
  }

  if (/row-level security|42501|permission denied|insufficient_privilege/i.test(raw)) {
    return 'Your account does not have permission for this right now. Ask the family admin to check Settings.';
  }

  if (/jwt expired|invalid refresh token|session_not_found|not authenticated/i.test(raw)) {
    return 'You were signed out for safety. Please sign in again.';
  }

  if (/otp_expired|token has expired|invalid login credentials|invalid otp/i.test(raw)) {
    return 'That login code is wrong or expired. Tap Send again to get a new one.';
  }

  if (/duplicate key|23505|already exists/i.test(raw)) {
    return 'This is already saved.';
  }

  if (/mime type|unsupported media/i.test(raw)) {
    return 'Please choose a PDF or a photo (JPG, PNG, or WebP).';
  }

  return raw.length <= 180 ? raw : fallback;
}
