import { parseMessageBody, parseMessageId } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { chatFailureResponse, invalidConversationId, invalidMessageId, readConversationId } from '@/lib/chat-api';
import { notifyNewMessage, postMessage, precheckPost } from '@/lib/chat-messages';
import { readForm, readSingleFile, rejectUnknownForm } from '@/lib/form-data';
import { fileErrorResponse } from '@/lib/image-api';
import { FileValidationError } from '@/lib/local-files';
import { deleteLocalImagesQuietly, processAndSaveImage } from '@/lib/local-images';
import { withAuth } from '@/lib/middleware/withAuth';

export const dynamic = 'force-dynamic';

const FIELDS = ['image', 'body', 'replyToId'] as const;

const formText = (value: FormDataEntryValue | null): string | null => (typeof value === 'string' ? value : null);

/**
 * POST /api/private/conversations/:id/images — multipart `image` (1 photo, ≤ 10 MB) + optional
 * `body` (caption) and `replyToId`. Sends a message with the photo (folder `chats`, sizes thumb /
 * medium / large). 201 `ChatMessage` · 400 { field: image, code: required | too_many |
 * invalid_image } / body / replyToId · 413 too_large · 403 read-only · 404 · 429 rate_limited.
 * Permissions and the rate limit are checked before the photo is processed; if the message
 * cannot be stored the files are deleted.
 */
export const POST = withAuth(async (request, { params }) => {
  try {
    const id = readConversationId(params.id);
    if (!id) return invalidConversationId();
    const viewer = request.userId!;

    const parsed = await readForm(request);
    if (!parsed.ok) return parsed.response;
    const unknown = rejectUnknownForm(parsed.form, FIELDS);
    if (unknown) return unknown;
    const caption = parseMessageBody(formText(parsed.form.get('body')), { allowEmpty: true });
    if (!caption.ok) return fail('Invalid chat data', 400, { field: caption.field, code: caption.code });
    const rawReply = formText(parsed.form.get('replyToId'));
    const replyToId = rawReply ? parseMessageId(rawReply) : null;
    if (rawReply && !replyToId) return invalidMessageId('replyToId');
    const file = await readSingleFile(parsed.form, 'image');
    if (!file.ok) return file.response;

    const blocked = await precheckPost(viewer, id);
    if (blocked) return chatFailureResponse(blocked);

    let pathBase: string;
    try {
      pathBase = await processAndSaveImage(file.buffer, 'chats', id);
    } catch (error) {
      if (error instanceof FileValidationError) return fileErrorResponse(error, 'image');
      throw error;
    }

    let result;
    try {
      result = await postMessage(viewer, id, { body: caption.value || null, imagePathBase: pathBase, replyToId });
    } catch (error) {
      await deleteLocalImagesQuietly([pathBase]);
      throw error;
    }
    if (!result.ok) {
      await deleteLocalImagesQuietly([pathBase]);
      return chatFailureResponse(result);
    }
    await notifyNewMessage(result.notice);
    return ok(result.message, 201);
  } catch (error) {
    console.error('[Chat] POST image error:', error);
    return fail('Internal server error', 500);
  }
});
