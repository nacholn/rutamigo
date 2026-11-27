import type { AvatarResult } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { profileExists, swapAvatar } from '@/lib/entity-images';
import { clearSingleImage, commitSingleImage, receiveSingleImage } from '@/lib/image-api';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

const noProfile = () => fail('Profile not found', 404, { reason: 'no_profile' });

/**
 * PUT /api/private/me/avatar — multipart `avatar` (one image, 10 MB; thumb + small WebP).
 * Replaces the current avatar; the old files are deleted after the commit.
 * 200 AvatarResult · 400 { field: 'avatar', code } / unknown field · 404 no_profile · 413.
 */
export const PUT = withAuth(async (request) => {
  try {
    const userId = request.userId!;
    const received = await receiveSingleImage(request, 'avatar', 'profiles', userId, async () =>
      (await profileExists(userId)) ? null : noProfile()
    );
    if (!received.ok) return received.response;
    if (!(await commitSingleImage(received.pathBase, (p) => swapAvatar(userId, p)))) return noProfile();
    const data: AvatarResult = { avatarPathBase: received.pathBase };
    return ok(data, 200, 'Avatar updated');
  } catch (error) {
    console.error('[MeAvatar] PUT error:', error);
    return fail('Internal server error', 500);
  }
});

/** DELETE /api/private/me/avatar — removes the avatar (files too). 200 `{ avatarPathBase: null }` · 404. */
export const DELETE = withAuth(async (request) => {
  try {
    const userId = request.userId!;
    if (!(await clearSingleImage((p) => swapAvatar(userId, p)))) return noProfile();
    const data: AvatarResult = { avatarPathBase: null };
    return ok(data, 200, 'Avatar removed');
  } catch (error) {
    console.error('[MeAvatar] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
