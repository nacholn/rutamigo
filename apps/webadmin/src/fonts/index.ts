import localFont from 'next/font/local';

/**
 * Self-hosted brand fonts (latin subset, variable weight; SIL Open Font License).
 * Not `next/font/google`: that downloads at build time and has broken Docker/CI builds
 * when Google answered with font URLs it could not parse.
 */
export const jakarta = localFont({
  src: './plus-jakarta-sans-latin-variable.woff2',
  weight: '400 800',
  display: 'swap',
  variable: '--font-jakarta',
});

export const unbounded = localFont({
  src: './unbounded-latin-variable.woff2',
  weight: '500 900',
  display: 'swap',
  variable: '--font-unbounded',
});
