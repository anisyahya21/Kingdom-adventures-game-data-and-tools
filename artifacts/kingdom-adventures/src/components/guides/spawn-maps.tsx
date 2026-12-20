import { useRef, useState, type PointerEvent } from "react";
import { NATIVE_MAP } from "@/lib/monster-truth";

type Point = { x: number; y: number };
const center = { x: 0.5, y: 0.5 };
const magnification = 8;
// Match the camera and tile dimensions used to render both FAQ images.
const imageWidth = 7880;
const imageHeight = 4020;
const mapSize = 160;
const areaSize = mapSize / NATIVE_MAP.length;

function levelMapPoint(x: number, y: number): Point {
  return { x: 3940 + (x - y) * 24, y: 102 + (x + y) * 12 };
}

const levelGridPath = Array.from({ length: NATIVE_MAP.length + 1 }, (_, index) => {
  const edge = index * areaSize - 0.5;
  const start = -0.5;
  const end = mapSize - 0.5;
  const a = levelMapPoint(edge, start);
  const b = levelMapPoint(edge, end);
  const c = levelMapPoint(start, edge);
  const d = levelMapPoint(end, edge);
  return `M${a.x} ${a.y}L${b.x} ${b.y}M${c.x} ${c.y}L${d.x} ${d.y}`;
}).join(" ");

const levelLabels = NATIVE_MAP.flatMap((row, y) => row.map(({ level }, x) => ({
  key: `${x},${y}`,
  level,
  point: levelMapPoint((x + 0.5) * areaSize - 0.5, (y + 0.5) * areaSize - 0.5),
})));

function MapLevels({ zoom }: { zoom: Point | null }) {
  const scale = zoom ? magnification : 1;
  const focus = zoom ?? center;
  const viewWidth = imageWidth / scale;
  const viewHeight = imageHeight / scale;
  const left = focus.x * imageWidth - viewWidth / 2;
  const top = focus.y * imageHeight - viewHeight / 2;

  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0" data-level-overlay>
      <svg className="absolute inset-0 size-full" viewBox={`${left} ${top} ${viewWidth} ${viewHeight}`} preserveAspectRatio="none">
        <path d={levelGridPath} fill="none" stroke="#881337" strokeOpacity="0.96" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        <path d={levelGridPath} fill="none" stroke="#fb7185" strokeOpacity="0.95" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      {levelLabels.map(({ key, level, point }) => {
        const x = (point.x - left) / viewWidth;
        const y = (point.y - top) / viewHeight;
        if (x < 0 || x > 1 || y < 0 || y > 1) return null;
        return (
          <span key={key} className={`absolute -translate-x-1/2 -translate-y-1/2 border border-rose-400 bg-rose-950/85 font-semibold leading-none text-rose-50 ${zoom ? "rounded-sm px-1.5 py-1 text-xs" : "rounded-[2px] px-0.5 py-px text-[clamp(7px,0.9cqw,10px)]"}`}
            style={{ left: x * 100 + "%", top: y * 100 + "%" }}>
            {level}
          </span>
        );
      })}
    </span>
  );
}
const maps = [["normal", "Original terrain"], ["waste", "If original land becomes wasteland"]] as const;

// Both renders share a 7880 x 4020 frame. Use fractions so they stay aligned
// across screen sizes, including the stacked layout on phones.
function bounded({ x, y }: Point): Point {
  const edge = 0.5 / magnification;
  const clamp = (n: number) => Math.min(1 - edge, Math.max(edge, n));
  return { x: clamp(x), y: clamp(y) };
}

function position(event: PointerEvent<HTMLButtonElement>): Point {
  const rect = event.currentTarget.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
}

export function SpawnMaps() {
  const [zoom, setZoom] = useState<Point | null>(null);
  const [showLevels, setShowLevels] = useState(false);
  const [marker, setMarker] = useState<Point | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; start: Point; moved: boolean } | null>(null);
  const scale = zoom ? magnification : 1;

  function move(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (active && zoom && event.pointerId === active.id) {
      const dx = event.clientX - active.x;
      const dy = event.clientY - active.y;
      if (!active.moved && Math.hypot(dx, dy) < 4) return;
      active.moved = true;
      setZoom(bounded({
        x: active.start.x - dx / event.currentTarget.clientWidth / scale,
        y: active.start.y - dy / event.currentTarget.clientHeight / scale,
      }));
    } else if (event.pointerType === "mouse") {
      setMarker(position(event));
    }
  }

  return (
    <div className="@container rounded-xl border bg-background/60 p-3" id="spawn-compare">
      <div className="mb-2 flex justify-end">
        <button type="button" aria-pressed={showLevels} onClick={() => setShowLevels(value => !value)}
          className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${showLevels
            ? "border-primary/70 bg-primary/20 text-primary" : "border-border bg-muted/20 text-muted-foreground hover:bg-muted"}`}>
          <span aria-hidden="true" className="rounded border border-current px-1 text-[10px]">123</span>
          Show levels
        </button>
      </div>
      <div className="grid gap-3 @[680px]:grid-cols-2">
        {maps.map(([key, title]) => (
          <figure key={key} className="min-w-0">
            <figcaption className="mb-1.5 text-sm font-bold">{title}</figcaption>
            <button type="button" aria-label={title + (zoom ? " — zoom out" : " — zoom in")} aria-pressed={!!zoom}
              className={"relative block aspect-[1576/804] w-full select-none overflow-hidden rounded-lg focus-visible:ring-2 focus-visible:ring-primary " +
                (zoom ? "touch-none cursor-grab active:cursor-grabbing" : "touch-manipulation cursor-zoom-in")}
              onPointerDown={event => {
                if (!event.isPrimary || event.button !== 0) return;
                drag.current = null;
                if (!zoom) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: zoom, moved: false };
              }}
              onPointerMove={move}
              onPointerLeave={() => setMarker(null)}
              onPointerCancel={() => { drag.current = null; setMarker(null); }}
              onClick={event => {
                const moved = drag.current?.moved;
                drag.current = null;
                if (moved && event.detail) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const at = event.detail ? { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height } : center;
                setZoom(zoom ? null : bounded(at));
                setMarker(null);
              }}
              onKeyDown={event => {
                if (event.key === "Escape") setZoom(null);
                const step = 0.25 / scale;
                const arrows: Record<string, Point> = {
                  ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 },
                  ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step },
                };
                const delta = arrows[event.key];
                if (!zoom || !delta) return;
                event.preventDefault();
                setZoom(bounded({ x: zoom.x + delta.x, y: zoom.y + delta.y }));
              }}>
              <span className="pointer-events-none absolute inset-0" style={{
                transform: zoom ? `translate(${(0.5 - zoom.x) * scale * 100}%, ${(0.5 - zoom.y) * scale * 100}%) scale(${scale})` : undefined,
              }}>
                <img alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full" src={`/guides/faq/${key}-small.webp`} />
                {zoom && <img alt="" decoding="async" className="absolute inset-0 size-full" src={`/guides/faq/${key}.webp`} />}
              </span>
              {showLevels && <MapLevels zoom={zoom} />}
              {marker && <span aria-hidden className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ring-1 ring-black"
                style={{ left: marker.x * 100 + "%", top: marker.y * 100 + "%" }} />}
            </button>
          </figure>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">Reclaimed water and player-built bridges aren’t shown.</p>
    </div>
  );
}
