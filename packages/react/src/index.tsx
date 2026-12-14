'use client';
// React bindings for Scribex: <ScribexDiagram>, useScribexHistory and <ScribexReplay>.
// Safe to import in Next.js (App and Pages Router): nothing touches window or document at import or during a
// server render. Pass `scene` (fetched in a Server Component, say) and the diagram is server-rendered as SVG,
// then taken over on the client without a flash; pass `src` and it is fetched in the browser.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import type { Scene } from '@scribex/layout';
import { renderSvg } from '@scribex/render-svg';
import { hit, mount, type View } from '@scribex/web';

export type { Scene };
export type Theme = 'light' | 'dark' | 'auto';
export interface Version { key: string; version: string; msg?: string | null }

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const motion = (ms?: number) => matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms ?? 300;
const SVG_STYLE = 'display:block;width:100%;height:auto;margin:0 auto';

function useDark(theme: Theme): boolean {
  const [dark, setDark] = useState(theme === 'dark');
  useEffect(() => {
    if (theme !== 'auto') return setDark(theme === 'dark');
    const m = matchMedia('(prefers-color-scheme: dark)');
    setDark(m.matches);
    const on = () => setDark(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [theme]);
  return dark;
}

/** Split a share link (…/d/ID.html?k=KEY, .svg, .scene.json, .log.json or no extension) into its base and query. */
export function parseLink(link: string): { base: string; params: URLSearchParams } {
  const url = new URL(link, typeof location === 'undefined' ? 'https://scribex.dev' : location.href);
  const params = new URLSearchParams(url.search);
  for (const k of ['at', 'compare', 'theme']) params.delete(k);
  return { base: url.origin + url.pathname.replace(/\.(html|svg|scene\.json|log\.json|excalidraw)$/, ''), params };
}

/** The URL of one view of a share link, e.g. viewUrl(link, 'scene.json', { at, compare: '1' }). */
export function viewUrl(link: string, kind: 'scene.json' | 'log.json' | 'svg' | 'html' | 'excalidraw', extra: Record<string, string | undefined> = {}) {
  const { base, params } = parseLink(link);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) params.set(k, v);
  const q = params.toString();
  return `${base}.${kind}${q ? '?' + q : ''}`;
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  // share links are capabilities: never send cookies or the page URL along with them
  const r = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error(r.status === 404 ? 'Diagram not found, or the link has expired.' : `HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export interface ScribexDiagramProps {
  /** A .scene.json link (or any form of a share link). Fetched in the browser. */
  src?: string;
  /** A scene you already have. Rendered on the server too, so the first paint already shows the diagram. */
  scene?: Scene;
  /** A version key from the history: show the diagram as it was then. Changing it animates. */
  at?: string;
  /** Highlight what the shown version changed, with a one-line summary. */
  compare?: boolean;
  /** Default 'auto' (follows the system). Server rendering uses light for 'auto'. */
  theme?: Theme;
  /** Seconds between refreshes of `src`. Edits animate in. */
  live?: number;
  /** Transition length in ms. Default 300; 0 when the user prefers reduced motion. */
  animate?: number;
  onLoad?: (scene: Scene) => void;
  onSelect?: (target: { id: string; kind: 'node' | 'edge' }) => void;
  onError?: (message: string) => void;
  className?: string;
  style?: CSSProperties;
  /** Shown while the first scene loads. */
  fallback?: ReactNode;
}

export function ScribexDiagram({ src, scene: given, at, compare, theme = 'auto', live, animate, onLoad, onSelect, onError, className, style, fallback }: ScribexDiagramProps) {
  const [scene, setScene] = useState<Scene | undefined>(given);
  const [error, setError] = useState<string>();
  const [mounted, setMounted] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const server = useRef<HTMLDivElement>(null);
  const view = useRef<View | undefined>(undefined);
  const shown = useRef<string | undefined>(undefined);
  const drawnDark = useRef<boolean | undefined>(undefined);
  const dark = useDark(theme);
  const handlers = useRef({ onLoad, onSelect, onError });
  handlers.current = { onLoad, onSelect, onError };

  useEffect(() => { if (given) setScene(given); }, [given]);

  // fetch src (and poll when live)
  useEffect(() => {
    if (!src) return;
    let ctrl: AbortController | undefined;
    const load = () => {
      ctrl?.abort();
      const c = (ctrl = new AbortController());
      getJson<Scene>(viewUrl(src, 'scene.json', { at, compare: compare ? '1' : undefined }), c.signal)
        .then(s => { if (!c.signal.aborted) { setError(undefined); setScene(s); } })
        .catch(e => { if (!c.signal.aborted) { const m = String((e as Error).message ?? e); setError(m); handlers.current.onError?.(m); } });
    };
    load();
    const timer = live && live > 0 ? setInterval(load, Math.max(1, live) * 1000) : undefined;
    return () => { ctrl?.abort(); clearInterval(timer); };
  }, [src, at, compare, live]);

  // draw: mount once per theme, then keyed updates that animate
  useIsoLayoutEffect(() => {
    if (!scene || !host.current) return;
    const json = JSON.stringify(scene);
    if (view.current && shown.current === json) return;
    shown.current = json;
    if (view.current) view.current.update(scene);
    else {
      drawnDark.current = dark;
      view.current = mount(host.current, scene, { theme: dark ? 'dark' : 'light', animate: motion(animate) });
      if (server.current) server.current.style.display = 'none';
      setMounted(true);
    }
    view.current.svg.setAttribute('style', `${SVG_STYLE};max-width:${view.current.svg.getAttribute('width')}px`);
    handlers.current.onLoad?.(scene);
  }, [scene]);

  // theme changes redraw from scratch
  useEffect(() => {
    if (!view.current || !scene || !host.current || drawnDark.current === dark) return;
    drawnDark.current = dark;
    view.current.destroy();
    host.current.textContent = '';
    view.current = mount(host.current, scene, { theme: dark ? 'dark' : 'light', animate: motion(animate) });
    view.current.svg.setAttribute('style', `${SVG_STYLE};max-width:${view.current.svg.getAttribute('width')}px`);
  }, [dark]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { view.current?.destroy(); view.current = undefined; }, []);

  const click = useCallback((e: MouseEvent) => {
    const id = hit(e.target);
    const s = view.current && shown.current ? (JSON.parse(shown.current) as Scene) : undefined;
    if (!id || !s) return;
    handlers.current.onSelect?.({ id, kind: s.nodes.some(n => n.id === id) ? 'node' : 'edge' });
  }, []);

  // what the server (and the first client render, for hydration) draws
  const first = useMemo(() => given
    ? renderSvg(given, { theme: theme === 'dark' ? 'dark' : 'light', background: false })
      .replace('<svg ', `<svg style="${SVG_STYLE};max-width:${given.width}px" `)
    : '', []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={className} style={{ position: 'relative', ...style }} data-scribex="">
      <div role="img" aria-label={scene?.title ? `Diagram: ${scene.title}` : 'Diagram'}>
        {!mounted && first ? <div ref={server} dangerouslySetInnerHTML={{ __html: first }} /> : null}
        {!mounted && !first && !error ? fallback ?? null : null}
        {error ? <div data-scribex-error="" style={{ font: '13px/1.4 system-ui, sans-serif', color: '#71717A', padding: 16, border: '1px dashed #D4D4D8', borderRadius: 8 }}>{error}</div> : null}
        <div ref={host} onClick={click} style={error ? { display: 'none' } : undefined} />
      </div>
      {scene ? <Describe scene={scene} /> : null}
    </div>
  );
}

/** a plain-text reading of the diagram for screen readers */
function Describe({ scene }: { scene: Scene }) {
  const name = new Map(scene.nodes.filter(n => !n.style?.activation).map(n => [n.id, n.lines.join(' ')]));
  const links = scene.edges.filter(e => !e.style?.lifeline && !e.style?.pinline && name.has(e.from) && name.has(e.to));
  return (
    <div style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
      <ul>{[...name].filter(([, t]) => t).map(([id, t]) => <li key={id}>{t}</li>)}</ul>
      {links.length ? <ul>{links.map(e => <li key={e.id}>{`${name.get(e.from)} to ${name.get(e.to)}${e.label ? `: ${e.label.lines.join(' ')}` : ''}`}</li>)}</ul> : null}
    </div>
  );
}

export interface History {
  versions: Version[];
  /** index of the version on show */
  index: number;
  /** its key, for <ScribexDiagram at> */
  at?: string;
  error?: string;
  playing: boolean;
  show(index: number): void;
  next(): void;
  previous(): void;
  /** play from the start (or from here), one version per `interval` ms; toggles */
  play(): void;
  pause(): void;
}

/**
 * The versions of a shared diagram (from its .log.json) and a cursor over them.
 * `start` picks the version shown first: 'first' (default) or 'last'.
 */
export function useScribexHistory(link: string | undefined, { interval = 1600, start = 'first' }: { interval?: number; start?: 'first' | 'last' } = {}): History {
  const [versions, setVersions] = useState<Version[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string>();
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!link) return;
    const c = new AbortController();
    getJson<Version[]>(viewUrl(link, 'log.json'), c.signal)
      .then(v => { setVersions(v); setIndex(start === 'last' ? Math.max(0, v.length - 1) : 0); setError(v.length ? undefined : 'This diagram has no versions yet.'); })
      .catch(e => { if (!c.signal.aborted) setError(String((e as Error).message ?? e)); });
    return () => c.abort();
  }, [link, start]);

  useEffect(() => {
    if (!playing) return;
    if (index >= versions.length - 1) return setPlaying(false);
    const t = setTimeout(() => setIndex(i => i + 1), interval);
    return () => clearTimeout(t);
  }, [playing, index, interval, versions.length]);

  const clamp = useCallback((i: number) => Math.max(0, Math.min(versions.length - 1, i)), [versions.length]);
  return {
    versions, index, at: versions[index]?.key, error, playing,
    show: i => { setPlaying(false); setIndex(clamp(i)); },
    next: () => { setPlaying(false); setIndex(i => clamp(i + 1)); },
    previous: () => { setPlaying(false); setIndex(i => clamp(i - 1)); },
    play: () => {
      if (playing) return setPlaying(false);
      if (index >= versions.length - 1) setIndex(0);
      setPlaying(true);
    },
    pause: () => setPlaying(false),
  };
}

export interface ScribexReplayProps extends Omit<ScribexDiagramProps, 'src' | 'at' | 'scene'> {
  /** A share link in any form: …/d/ID.html?k=KEY, .scene.json?k=KEY, … */
  link: string;
  /** ms per version when playing. Default 1600. */
  interval?: number;
  /** Show the first version (default) or the latest one first. */
  start?: 'first' | 'last';
  /** Highlight what each version changed. Default true. */
  compare?: boolean;
}

/**
 * A ready-made player: the diagram, play/step buttons, a slider and the list of versions.
 * Lightly styled; every part has a data-scribex-* attribute to style it from your CSS.
 */
export function ScribexReplay({ link, interval, start, compare = true, className, style, ...rest }: ScribexReplayProps) {
  const h = useScribexHistory(link, { interval, start });
  const btn: CSSProperties = { font: 'inherit', padding: '6px 10px', borderRadius: 6, border: '1px solid currentColor', background: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.85 };
  if (h.error) return <div className={className} style={style} data-scribex-error="">{h.error}</div>;
  return (
    <div className={className} style={style} data-scribex-replay="">
      <div data-scribex-controls="" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" style={btn} onClick={h.previous} aria-label="Previous version">‹</button>
        <button type="button" style={btn} onClick={h.play} aria-label={h.playing ? 'Pause' : 'Play history'}>{h.playing ? 'Pause' : 'Play'}</button>
        <button type="button" style={btn} onClick={h.next} aria-label="Next version">›</button>
        <small aria-live="polite" style={{ marginLeft: 6, opacity: 0.7 }}>{h.versions.length ? `v${h.index + 1} of ${h.versions.length}` : 'Loading…'}</small>
      </div>
      {h.at ? <ScribexDiagram {...rest} src={link} at={h.at} compare={compare} style={{ margin: '16px 0' }} /> : null}
      <input type="range" min={0} max={Math.max(0, h.versions.length - 1)} value={h.index} onChange={e => h.show(Number(e.target.value))} aria-label="Version" style={{ width: '100%' }} data-scribex-slider="" />
      <ol data-scribex-versions="" style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', display: 'grid', gap: 2 }}>
        {h.versions.map((v, i) => (
          <li key={v.key}>
            <button type="button" onClick={() => h.show(i)} aria-current={i === h.index} style={{ ...btn, border: 0, width: '100%', textAlign: 'left', fontWeight: i === h.index ? 600 : 400, opacity: i === h.index ? 1 : 0.7 }}>
              v{i + 1} · {v.msg || 'Untitled change'}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
