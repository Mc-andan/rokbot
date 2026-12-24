import { describe, expect, it } from 'vitest';
import { withVncQueryParams } from '@/components/computer/vnc-helpers';

/** The socket noVNC 1.5+ opens: it resolves the page's `path` against the page URL. */
function socketOf(pageUrl: string): string {
  const page = new URL(pageUrl, 'https://host.example');
  return new URL(page.searchParams.get('path') ?? '', page).toString();
}

describe('withVncQueryParams socket path', () => {
  const page = (path: string) => `/vnc/fork/vnc.html?path=${encodeURIComponent(path)}&ticket=t`;
  const socket = 'https://host.example/vnc/fork/websockify?token=9&ticket=t';

  it.each([
    ['/vnc/fork/websockify?token=9&ticket=t'],
    ['vnc/fork/websockify?token=9&ticket=t'],
    ['//vnc/fork/websockify?token=9&ticket=t'],
  ])('reaches the socket route from path=%s', (path) => {
    const url = withVncQueryParams(page(path), { view_only: true });
    expect(socketOf(url)).toBe(socket);
    expect(new URL(url, 'https://host.example').searchParams.get('view_only')).toBe('true');
  });

  it('never leaves a protocol-relative path that could point the socket at another host', () => {
    expect(socketOf(withVncQueryParams(page('//evil.example/x'), {}))).toBe('https://host.example/vnc/fork/evil.example/x');
  });
});
