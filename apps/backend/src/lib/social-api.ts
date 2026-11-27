import { fail } from './api-response';
import { isUuid } from './validation';

/**
 * Responses shared by the social routes. "Not available" covers a missing user, an inactive
 * account and a block in either direction alike, so nobody can tell they were blocked.
 */
export const notAvailable = () => fail('User not available', 404, { reason: 'user_not_available' });

export const invalidCursor = () => fail('Invalid cursor', 400, { field: 'cursor' });

export const invalidUserId = () => fail('Invalid user id', 400, { field: 'userId' });

export const noProfile = () => fail('Profile required', 403, { reason: 'no_profile' });

/** `{ userId }` from a JSON body, or null when it is missing or not a UUID. */
export function readUserId(body: Record<string, unknown> | null): string | null {
  return body && isUuid(body.userId) ? body.userId.toLowerCase() : null;
}
