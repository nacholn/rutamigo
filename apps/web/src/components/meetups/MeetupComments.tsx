'use client';

import { useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { CornerDownRight, MessageCircle, Reply, Send, Trash2, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { MEETUP_COMMENT_MAX_LENGTH, parseCommentContent, type MeetupComment } from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { UserAvatar } from '@/components/people/UserAvatar';
import { userProfilePath } from '@/components/people/UserListCard';
import { LoadMoreButton } from '@/components/ui/ListGrid';
import { Button, TextArea } from '@/components/ui/form';
import { useDisplayName } from '@/hooks/useDisplayName';
import { usePagedList } from '@/hooks/usePagedList';
import { privateApi } from '@/lib/api';
import { formatMeetupShort, meetupErrorKey } from '@/lib/meetups';
import { MeetupSection } from './MeetupStates';

/**
 * Comments (#comments, the meetup_comment notification's target): oldest first with keyset
 * "load more", a composer with reply-to (when `canComment`) and delete for `canDelete`.
 */
export function MeetupComments({ meetupId, canComment, timeZone }: { meetupId: string; canComment: boolean; timeZone: string }) {
  const t = useTranslations('meetups.comments');
  const errorsT = useTranslations('meetups.errors');
  const listT = useTranslations('lists');
  const nameOf = useDisplayName();
  const locale = useLocale();
  const fieldId = useId();
  const path = `/api/private/meetups/${encodeURIComponent(meetupId)}/comments` as const;
  const list = usePagedList<MeetupComment>(path, {}, { pageSize: 30 });
  const [content, setContent] = useState('');
  const [replyTo, setReplyTo] = useState<MeetupComment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [toDelete, setToDelete] = useState<MeetupComment | null>(null);

  const byId = new Map(list.items.map((c) => [c.id, c]));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseCommentContent(content);
    if (!parsed.ok) return setError(t(`errors.${parsed.code === 'too_long' ? 'tooLong' : 'required'}`, { max: MEETUP_COMMENT_MAX_LENGTH }));
    setError(null);
    setSending(true);
    const res = await privateApi<MeetupComment>(path, {
      method: 'POST',
      json: { content: parsed.value, ...(replyTo ? { replyToId: replyTo.id } : {}) },
    });
    setSending(false);
    if (!res.ok) {
      if (res.status === 400 && (res.details as { field?: string } | undefined)?.field === 'replyToId') {
        setReplyTo(null);
        return setError(t('errors.replyGone'));
      }
      return void toast.error(errorsT(meetupErrorKey(res)));
    }
    list.setItems((items) => [...items, res.data]);
    setContent('');
    setReplyTo(null);
  };

  const remove = async (comment: MeetupComment) => {
    const res = await privateApi<{ id: string; deleted: boolean }>(`${path}/${encodeURIComponent(comment.id)}`, { method: 'DELETE' });
    if (!res.ok && meetupErrorKey(res) !== 'gone') return void toast.error(errorsT(meetupErrorKey(res)));
    list.setItems((items) =>
      items.filter((c) => c.id !== comment.id).map((c) => (c.replyToId === comment.id ? { ...c, replyToId: null } : c))
    );
    toast.success(t('deleted'));
  };

  return (
    <MeetupSection id="comments" title={t('title')}>
      {list.status === 'loading' || list.status === 'idle' ? (
        <p className="text-muted-foreground">{t('loading')}</p>
      ) : list.status === 'error' ? (
        <div role="alert" className="space-y-2">
          <p className="text-sm font-semibold text-destructive">{listT('errorTitle')}</p>
          <Button variant="outline" onClick={list.retry}>
            {t('retry')}
          </Button>
        </div>
      ) : list.items.length === 0 ? (
        <p className="flex items-center gap-2 text-muted-foreground">
          <MessageCircle className="size-5" aria-hidden="true" />
          {t('empty')}
        </p>
      ) : (
        <ol className="space-y-4" aria-label={t('title')}>
          {list.items.map((comment) => {
            const parent = comment.replyToId ? byId.get(comment.replyToId) : null;
            return (
              <li key={comment.id} className="flex gap-3">
                <Link href={userProfilePath(locale, comment.author.userId)} className="shrink-0 rounded-full" tabIndex={-1} aria-hidden="true">
                  <UserAvatar name={comment.author.name} sport={comment.author.primarySport} pathBase={comment.author.avatarPathBase} />
                </Link>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <Link href={userProfilePath(locale, comment.author.userId)} className="font-bold hover:underline">
                      {nameOf(comment.author.name)}
                    </Link>
                    <time dateTime={comment.createdAt} className="text-xs text-muted-foreground tabular">
                      {formatMeetupShort(comment.createdAt, locale, timeZone)}
                    </time>
                  </p>
                  {parent && (
                    <p className="mt-1 flex items-center gap-1 truncate text-xs text-muted-foreground">
                      <CornerDownRight className="size-3.5 shrink-0" aria-hidden="true" />
                      {t('inReplyTo', { name: nameOf(parent.author.name) })}
                      <span className="truncate italic">“{parent.content}”</span>
                    </p>
                  )}
                  <p className="mt-1 whitespace-pre-wrap break-words">{comment.content}</p>
                  <div className="mt-1 flex gap-1">
                    {canComment && (
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTo(comment);
                          document.getElementById(fieldId)?.focus();
                        }}
                        className="inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-xs font-bold text-primary hover:bg-primary-soft"
                        aria-label={t('replyTo', { name: nameOf(comment.author.name) })}
                      >
                        <Reply className="size-4" aria-hidden="true" />
                        {t('reply')}
                      </button>
                    )}
                    {comment.canDelete && (
                      <button
                        type="button"
                        onClick={() => setToDelete(comment)}
                        className="inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-xs font-bold text-destructive hover:bg-destructive-soft"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        {t('delete')}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {list.hasMore && (
        <LoadMoreButton onClick={list.loadMore} loading={list.loadingMore} label={t('loadMore')} loadingLabel={listT('loadingMore')} />
      )}

      {canComment ? (
        <form onSubmit={submit} noValidate className="mt-5 space-y-2 border-t border-border pt-5">
          {replyTo && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-1 text-sm">
              <span className="truncate">{t('replyingTo', { name: nameOf(replyTo.author.name) })}</span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                aria-label={t('cancelReply')}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-input"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          )}
          <label htmlFor={fieldId} className="block text-sm font-bold">
            {t('label')}
          </label>
          <TextArea
            id={fieldId}
            value={content}
            maxLength={MEETUP_COMMENT_MAX_LENGTH}
            placeholder={t('placeholder')}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${fieldId}-error` : undefined}
            onChange={(e) => {
              setContent(e.target.value);
              setError(null);
            }}
            className="min-h-20"
          />
          {error && (
            <p id={`${fieldId}-error`} role="alert" className="text-sm font-semibold text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end">
            <Button type="submit" loading={sending}>
              <Send aria-hidden="true" />
              {t('send')}
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-5 border-t border-border pt-5 text-sm text-muted-foreground">{t('cannotComment')}</p>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t('deleteTitle')}
        description={t('deleteDescription')}
        confirmText={t('deleteConfirm')}
        cancelText={t('cancel')}
        variant="destructive"
        onConfirm={() => toDelete && void remove(toDelete)}
      />
    </MeetupSection>
  );
}
