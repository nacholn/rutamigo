import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LOGO_LANES, Logo, LogoMark } from '@rutamigo/ui';

const brand = (file: string) => readFileSync(path.resolve(__dirname, '../../../../brand', file), 'utf8');

describe('LogoMark', () => {
  it('is an accessible image named Rutamigo by default', () => {
    render(<LogoMark />);
    expect(screen.getByRole('img', { name: 'Rutamigo' })).toBeInTheDocument();
  });

  it('is hidden from assistive tech when the title is empty (decorative)', () => {
    const { container } = render(<LogoMark title="" />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('gives each instance its own gradient id', () => {
    const { container } = render(
      <>
        <LogoMark />
        <LogoMark />
      </>
    );
    const ids = [...container.querySelectorAll('linearGradient')].map((g) => g.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    container.querySelectorAll('rect').forEach((rect, i) => {
      expect(rect.getAttribute('fill')).toBe(`url(#${ids[i]})`);
    });
  });

  it('draws the two lanes of the r', () => {
    const { container } = render(<LogoMark />);
    const paths = [...container.querySelectorAll('path')].map((p) => p.getAttribute('d'));
    expect(paths).toEqual([LOGO_LANES.outer, LOGO_LANES.inner]);
  });
});

describe('Logo', () => {
  it('shows the wordmark once for screen readers and hides the mark', () => {
    const { container } = render(<Logo />);
    expect(screen.getByText('Rutamigo')).toHaveClass('sr-only');
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('brand SVGs', () => {
  it.each(['icon.svg', 'maskable.svg', 'icon-mono.svg', 'logo.svg', 'logo-dark.svg'])(
    '%s uses the same lane geometry as LogoMark',
    (file) => {
      const svg = brand(file);
      expect(svg).toContain(`d="${LOGO_LANES.outer}"`);
      expect(svg).toContain(`d="${LOGO_LANES.inner}"`);
    }
  );
});
