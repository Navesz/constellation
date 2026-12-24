"use client";

import {
  createElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import type { SkyData } from "@/lib/sky-data";
import { brightestFirst } from "@/lib/sky-data";
import {
  SKY_INKS,
  drawLettering,
  drawSky,
  repositoryUrl,
  starDelay,
  starTitle,
  type SkyNode,
  type SkyTheme,
} from "@/lib/sky-draw";
import { polar, type SkyStar } from "@/lib/sky-layout";
import { layoutForScreen, selectStar, type SkySelection } from "@/lib/sky-screen";
import type { SkyLocale } from "@/lib/sky-text";

const DEFAULT_SIZE = 720;
/** Longer than the last star needs, in sky.css and starDelay together. */
const FLIGHT_MS = 2000;

/** SVG spells its attributes with dashes; React wants the same names in camel case. */
function reactAttributes(attrs: SkyNode["attrs"] = {}) {
  return Object.fromEntries(Object.entries(attrs).map(([name, value]) => [
    name === "class" ? "className" : name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()),
    value,
  ]));
}

function element(node: SkyNode | string, key: number): ReactNode {
  if (typeof node === "string") return node;
  return createElement(
    node.tag,
    { key, ...reactAttributes(node.attrs) },
    ...(node.children ?? []).map(element),
  );
}

function useWidth() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(DEFAULT_SIZE);

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => {
      // Steps of 8 px: dragging a window edge does not redraw at every pixel.
      const next = Math.max(280, Math.floor(entry.contentRect.width / 8) * 8);
      setWidth(next);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}

/** Hairlines from the star to the two scales it is read on. */
function Reticle({ selection, theme }: { selection: SkySelection; theme: SkyTheme }) {
  const ink = SKY_INKS[theme];
  const { star, halo, name, layout: { center, rim } } = selection;
  const start = polar(center, star.angle, star.distance + halo);
  const end = polar(center, star.angle, rim);

  return (
    <g className="sky-reticle" aria-hidden="true">
      <circle cx={center.x} cy={center.y} r={star.distance} fill="none" stroke={ink.mark} strokeWidth={1} />
      <path d={`M${start.x} ${start.y}L${end.x} ${end.y}`} stroke={ink.mark} strokeWidth={1.2} />
      <circle cx={star.x} cy={star.y} r={halo} fill="none" stroke={ink.mark} strokeWidth={1.8} />
      {name ? (
        <text
          className="sans"
          x={name.textX}
          y={name.baseline}
          fontSize={name.fontSize}
          textAnchor={name.anchor}
          fill={ink.ink}
          stroke={ink.field}
          strokeWidth={5}
          strokeLinejoin="round"
          paintOrder="stroke"
        >
          {name.text}
        </text>
      ) : null}
    </g>
  );
}

export type SkyChartProps = {
  data: SkyData;
  theme: SkyTheme;
  locale: SkyLocale;
  /** An empty chart is a drawing of the instrument while GitHub is read. */
  waiting?: boolean;
  active: string | null;
  onActive: (name: string | null) => void;
  /** Reports how large stars are drawn, so that a legend outside can match. */
  onDisc?: (disc: number) => void;
  label: string;
};

export function SkyChart({ data, theme, locale, waiting = false, active, onActive, onDisc, label }: SkyChartProps) {
  const [ref, size] = useWidth();
  const id = useId();
  const reading = `${data.login} ${data.readAt}`;
  const [settled, setSettled] = useState("");
  // The flight happens once per reading; redrawing at another size must not repeat it.
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(reading), FLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [reading]);
  const layout = useMemo(() => layoutForScreen(data, size, locale), [data, size, locale]);
  useEffect(() => onDisc?.(layout.disc), [layout.disc, onDisc]);
  const drawing = useMemo(() => drawSky(layout, theme, locale), [layout, theme, locale]);
  const back = useMemo(() => drawing.back.map(element), [drawing]);
  const ranked = useMemo(
    () => [...layout.stars].sort((first, second) => brightestFirst(first.repository, second.repository)),
    [layout],
  );
  const current = layout.stars.find((star) => star.repository.name === active) ?? null;
  const selection = useMemo(() => (current ? selectStar(layout, current) : null), [current, layout]);
  const front = useMemo(
    () => (selection ? drawLettering(selection.layout, theme, locale) : drawing.front).map(element),
    [drawing, locale, selection, theme],
  );
  const optionId = (star: SkyStar) => `${id}-star-${star.order}`;

  const stars = useMemo(() => drawing.stars.map(({ star, shapes }) => (
    <g
      key={star.repository.name}
      id={`${id}-star-${star.order}`}
      className="sky-star"
      role="option"
      aria-selected={star.repository.name === active}
      aria-label={starTitle(data.login, star, locale)}
      style={{
        animationDelay: `${starDelay(star, layout.stars.length)}ms`,
        transformOrigin: `${layout.center.x}px ${layout.center.y}px`,
      }}
    >
      {shapes.map(element)}
    </g>
  )), [active, data.login, drawing, id, layout, locale]);

  function nearest(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * size;
    const y = ((event.clientY - box.top) / box.height) * size;
    let found: SkyStar | null = null;
    let closest = event.pointerType === "touch" ? 34 : 24;
    for (const star of layout.stars) {
      const distance = Math.hypot(star.x - x, star.y - y) - star.size;
      if (distance < closest) {
        closest = distance;
        found = star;
      }
    }
    return found;
  }

  function open(star: SkyStar) {
    window.open(repositoryUrl(data.login, star.repository.name), "_blank", "noopener,noreferrer");
  }

  function move(event: KeyboardEvent<SVGSVGElement>) {
    if (!ranked.length) return;
    if (event.key === "Escape") {
      onActive(null);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (current) open(current);
      return;
    }

    const count = layout.stars.length;
    const rank = current ? ranked.indexOf(current) : -1;
    const next: Record<string, () => SkyStar> = {
      ArrowRight: () => layout.stars[current ? (current.order + 1) % count : 0],
      ArrowLeft: () => layout.stars[current ? (current.order - 1 + count) % count : count - 1],
      ArrowDown: () => ranked[Math.min(count - 1, rank + 1)],
      ArrowUp: () => ranked[Math.max(0, rank - 1)],
      Home: () => layout.stars[0],
      End: () => layout.stars[count - 1],
    };
    const chosen = next[event.key]?.();
    if (!chosen) return;
    event.preventDefault();
    onActive(chosen.repository.name);
  }

  return (
    <div className="sky-chart" ref={ref}>
      <svg
        key={reading}
        viewBox={`0 0 ${size} ${size}`}
        className={[
          waiting ? "is-waiting" : settled === reading ? "" : "is-entering",
          current ? "has-star" : "",
        ].join(" ").trim() || undefined}
        {...(waiting || !ranked.length
          ? { role: "img", "aria-label": label }
          : {
              role: "listbox",
              tabIndex: 0,
              "aria-label": label,
              "aria-activedescendant": current ? optionId(current) : undefined,
              onKeyDown: move,
              onFocus: () => {
                if (!current) onActive(ranked[0].repository.name);
              },
              onPointerMove: (event: PointerEvent<SVGSVGElement>) => {
                if (event.pointerType === "touch") return;
                const star = nearest(event);
                if (star) onActive(star.repository.name);
              },
              onPointerLeave: (event: PointerEvent<SVGSVGElement>) => {
                if (event.pointerType !== "touch" && document.activeElement !== event.currentTarget) onActive(null);
              },
              onPointerUp: (event: PointerEvent<SVGSVGElement>) => {
                const star = nearest(event);
                if (!star) return;
                // A finger covers the star it touches, so it selects; the link is in the reading.
                if (event.pointerType === "touch") onActive(star.repository.name);
                else if (event.button === 0) open(star);
              },
            })}
      >
        <g aria-hidden="true">{back}</g>
        <g role="presentation" {...reactAttributes(drawing.outline)}>{stars}</g>
        <g aria-hidden="true">{front}</g>
        {selection ? <Reticle selection={selection} theme={theme} /> : null}
      </svg>
    </div>
  );
}
