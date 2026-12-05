import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';
import { createQueryClient } from '../src/query.ts';

type Handler = (body: any, url: URL) => unknown | Promise<unknown>;
export type MockRoutes = Record<string, Handler | object | null>;

/** Error-response helper for mock routes. */
export class Reply {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown) {
    this.status = status;
    this.body = body;
  }
}

/**
 * Stubs fetch. Keys are "METHOD /path" (path without the /api prefix and without query string).
 * Values are a JSON body, a function (body, url) → JSON body, or a Reply.
 */
export function mockApi(routes: MockRoutes) {
  const calls: { method: string; path: string; body: any; url: URL }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    const path = url.pathname.replace(/^\/api/, '');
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({ method, path, body, url });
    const key = `${method} ${path}`;
    if (!(key in routes)) return new Response(JSON.stringify({ code: 'not_found' }), { status: 404 });
    let out: unknown = routes[key];
    if (typeof out === 'function') out = await (out as Handler)(body, url);
    if (out instanceof Reply) return new Response(JSON.stringify(out.body), { status: out.status });
    if (out === null || out === undefined) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock, called: (key: string) => calls.filter((c) => `${c.method} ${c.path}` === key) };
}

export class FakeSocket {
  connected = false;
  handlers = new Map<string, Set<(...a: any[]) => void>>();
  emitted: { name: string; payload: unknown }[] = [];
  on(name: string, fn: (...a: any[]) => void) {
    if (!this.handlers.has(name)) this.handlers.set(name, new Set());
    this.handlers.get(name)!.add(fn);
    return this;
  }
  off(name: string, fn?: (...a: any[]) => void) {
    if (fn) this.handlers.get(name)?.delete(fn);
    else this.handlers.delete(name);
    return this;
  }
  emit(name: string, payload?: unknown) {
    this.emitted.push({ name, payload });
    return this;
  }
  disconnect() {
    this.connected = false;
    return this;
  }
  /** Simulate a server event. */
  serverEmit(name: string, ...args: unknown[]) {
    if (name === 'connect') this.connected = true;
    if (name === 'disconnect') this.connected = false;
    for (const fn of this.handlers.get(name) ?? []) fn(...args);
  }
}

export function renderApp(ui: ReactNode, opts: { path?: string; route?: string; queryClient?: QueryClient; extraRoutes?: Record<string, ReactNode> } = {}) {
  const qc = opts.queryClient ?? createQueryClient();
  const route = opts.route ?? '/';
  const utils = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={opts.path ?? '/'} element={ui} />
          {Object.entries(opts.extraRoutes ?? {}).map(([p, el]) => (
            <Route key={p} path={p} element={el} />
          ))}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...utils, queryClient: qc };
}
