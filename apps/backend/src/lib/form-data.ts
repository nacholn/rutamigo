import type { NextRequest, NextResponse } from 'next/server';
import { IMAGE_LIMITS, type ApiResponse, type ImageUploadErrorCode } from '@rutamigo/config';
import { fail } from './api-response';

/**
 * Multipart helpers for the upload routes. Sizes are always checked from `file.size` (and the
 * request's Content-Length) BEFORE a byte is copied into a Buffer, so an oversized upload is
 * refused with 413 without reading it again.
 */

type Failure = NextResponse<ApiResponse>;

/** Room for the multipart boundaries and the other fields around the files. */
const MULTIPART_OVERHEAD = 64 * 1024;

const fileFailure = (error: string, status: 400 | 413, field: string, code: ImageUploadErrorCode): Failure =>
  fail(error, status, { field, code });

/**
 * Parses the multipart body. 413 when Content-Length already says it holds more than
 * `maxFiles` files of `maxBytes`; 400 when it is not form data.
 */
export async function readForm(
  request: NextRequest,
  { maxFiles = 1, maxBytes = IMAGE_LIMITS.maxBytes }: { maxFiles?: number; maxBytes?: number } = {}
): Promise<{ ok: true; form: FormData } | { ok: false; response: Failure }> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxFiles * maxBytes + MULTIPART_OVERHEAD) {
    return { ok: false, response: fail('The upload is too large', 413, { code: 'too_large' }) };
  }
  try {
    return { ok: true, form: await request.formData() };
  } catch {
    return { ok: false, response: fail('Invalid form data', 400) };
  }
}

/** 400 { field } when the form carries a field the endpoint does not accept; null when clean. */
export function rejectUnknownForm(form: FormData, allowed: readonly string[]): Failure | null {
  for (const key of new Set(form.keys())) {
    if (!allowed.includes(key)) return fail('Unknown field', 400, { field: key });
  }
  return null;
}

/**
 * Exactly one non-empty file in `field`, at most `maxBytes` (checked before reading it).
 * 400 { field, code: 'required' | 'too_many' } · 413 { field, code: 'too_large' }.
 */
export async function readSingleFile(
  form: FormData,
  field: string,
  maxBytes: number = IMAGE_LIMITS.maxBytes
): Promise<{ ok: true; buffer: Buffer } | { ok: false; response: Failure }> {
  const values = form.getAll(field);
  if (values.length > 1) return { ok: false, response: fileFailure('Send one file', 400, field, 'too_many') };
  const file = values[0];
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, response: fileFailure('Choose a file', 400, field, 'required') };
  }
  if (file.size > maxBytes) {
    return { ok: false, response: fileFailure('The file must be 10 MB or less', 413, field, 'too_large') };
  }
  return { ok: true, buffer: Buffer.from(await file.arrayBuffer()) };
}

/**
 * 1..maxCount non-empty files in `field`, each at most `maxBytes` (all checked before any is
 * read). 400 { field, code: 'required' | 'too_many' } · 413 { field, code: 'too_large' }.
 */
export async function readFiles(
  form: FormData,
  field: string,
  maxCount: number,
  maxBytes: number = IMAGE_LIMITS.maxBytes
): Promise<{ ok: true; buffers: Buffer[] } | { ok: false; response: Failure }> {
  const values = form.getAll(field);
  if (values.some((v) => !(v instanceof File))) {
    return { ok: false, response: fileFailure('Only files are accepted', 400, field, 'required') };
  }
  const files = (values as File[]).filter((f) => f.size > 0);
  if (files.length === 0) return { ok: false, response: fileFailure('Choose at least one file', 400, field, 'required') };
  if (files.length > maxCount) return { ok: false, response: fileFailure('Too many files', 400, field, 'too_many') };
  if (files.some((f) => f.size > maxBytes)) {
    return { ok: false, response: fileFailure('Each file must be 10 MB or less', 413, field, 'too_large') };
  }
  return { ok: true, buffers: await Promise.all(files.map(async (f) => Buffer.from(await f.arrayBuffer()))) };
}
