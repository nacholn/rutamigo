import { imageSrcSetAttr, imageUrl, type ImageSize } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { apiSrcSet, apiUrl } from '@/lib/native/api-url';

/**
 * An uploaded photo by its path base. Plain <img> on purpose: the files are already resized
 * WebP, next/image would only resize them again. `srcSet` lists only the sizes the folder
 * stores (avatars: 200/480), so the browser never asks for a file that does not exist; `size`
 * is the fallback `src`. In the native app the /uploads paths point at the website (api-url.ts).
 */
export function ResponsiveImage({
  pathBase,
  alt,
  size = 'medium',
  sizes = '(min-width: 768px) 768px, 100vw',
  className,
  loading = 'lazy',
  onError,
}: {
  pathBase: string;
  alt: string;
  size?: ImageSize;
  /** Rendered width hint for srcSet ("96px", "(min-width: 768px) 50vw, 100vw"). */
  sizes?: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  onError?: () => void;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- pre-resized uploads, see above
    <img
      src={apiUrl(imageUrl(pathBase, size))}
      srcSet={apiSrcSet(imageSrcSetAttr(pathBase))}
      sizes={sizes}
      alt={alt}
      loading={loading}
      decoding="async"
      onError={onError}
      className={cn('bg-muted object-cover', className)}
    />
  );
}
