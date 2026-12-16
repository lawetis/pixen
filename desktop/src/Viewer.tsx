import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  Minus,
  Plus,
  Scan,
  ScanLine,
  BoxSelect,
  MousePointer2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "./lib/language";
import type { Box, Doc } from "./lib/api";
export type Selection = { id?: string; bbox: Box };
type Props = {
  doc: Doc;
  url: string;
  selected?: Selection;
  select: (s?: Selection) => void;
  hover: string;
  onHover: (id: string) => void;
};

export function Viewer({ doc, url, selected, select, hover, onHover }: Props) {
  const { t } = useLanguage();
  const [width, height] = doc.size;
  const [zoom, setZoom] = useState(1),
    [boxes, setBoxes] = useState(true),
    [draw, setDraw] = useState(false);
  const surface = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const start = useRef<number[] | null>(null);
  const [draft, setDraft] = useState<Box>();
  useEffect(() => {
    const el = surface.current!;
    const observer = new ResizeObserver(([e]) => {
      if (e.contentRect.width <= 56 || e.contentRect.height <= 56) return;
      setScale(
        Math.min(
          (e.contentRect.width - 8) / width,
          (e.contentRect.height - 8) / height,
          1,
        ),
      );
    });
    observer.observe(el);
    function zoomWheel(e: WheelEvent) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      changeZoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e);
    }
    el.addEventListener("wheel", zoomWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", zoomWheel);
      observer.disconnect();
    };
  }, [width, height]);
  // Keep the point under the mouse fixed as the scrollable canvas grows.
  const anchor = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const ratio = scale * zoom;
  function point(e: PointerEvent) {
    const p = e.currentTarget.getBoundingClientRect();
    return [
      Math.min(width, Math.max(0, Math.round((e.clientX - p.x) / ratio))),
      Math.min(height, Math.max(0, Math.round((e.clientY - p.y) / ratio))),
    ];
  }
  function rect([x, y, w, h]: Box) {
    return {
      left: x * ratio,
      top: y * ratio,
      width: (w - x) * ratio,
      height: (h - y) * ratio,
    };
  }
  function changeZoom(factor: number, event?: WheelEvent) {
    const el = surface.current;
    const frame = el?.firstElementChild;
    if (el && frame) {
      const view = el.getBoundingClientRect(),
        image = frame.getBoundingClientRect();
      const left = event ? event.clientX - view.left : el.clientWidth / 2;
      const top = event ? event.clientY - view.top : el.clientHeight / 2;
      anchor.current = {
        left,
        top,
        x: Math.min(
          1,
          Math.max(0, (left + view.left - image.left) / image.width),
        ),
        y: Math.min(
          1,
          Math.max(0, (top + view.top - image.top) / image.height),
        ),
      };
    }
    setZoom((z) => Math.max(0.4, Math.min(6, z * factor)));
  }
  useEffect(() => {
    if (!draw) return;
    function stop(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.key !== "Escape" ||
        !surface.current?.offsetWidth ||
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
        return;
      e.preventDefault();
      start.current = null;
      setDraft(undefined);
      setDraw(false);
    }
    document.addEventListener("keydown", stop);
    return () => document.removeEventListener("keydown", stop);
  }, [draw]);
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const point = anchor.current;
    if (point) {
      anchor.current = null;
      el.scrollTo({
        left: 20 + width * ratio * point.x - point.left,
        top: 20 + height * ratio * point.y - point.top,
      });
      return;
    }
    if (!selected) return;
    const [x, y, x2, y2] = selected.bbox;
    el.scrollTo({
      left: 20 + ((x + x2) * ratio) / 2 - el.clientWidth / 2,
      top: 20 + ((y + y2) * ratio) / 2 - el.clientHeight / 2,
    });
  }, [selected, ratio, width, height]);
  return (
    <div className="canvas">
      <div className="viewport" ref={surface}>
        <div
          className="frame"
          style={{
            width: width * ratio,
            height: height * ratio,
            cursor: draw ? "crosshair" : "default",
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            if (!draw) {
              if (selected && e.target === e.currentTarget) select();
              return;
            }
            start.current = point(e);
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            const [x, y] = point(e),
              [a, b] = start.current;
            setDraft([
              Math.min(a, x),
              Math.min(b, y),
              Math.max(x, a),
              Math.max(y, b),
            ]);
          }}
          onPointerUp={() => {
            if (!start.current) return;
            start.current = null;
            if (draft && draft[2] - draft[0] > 2 && draft[3] - draft[1] > 2) {
              select({ bbox: draft });
              setDraw(false);
            }
            setDraft(undefined);
          }}
          onPointerCancel={() => {
            start.current = null;
            setDraft(undefined);
          }}
        >
          <img alt={doc.name} src={url} draggable={false} />
          {doc.regions.map((r) => {
            const hot = r.id === selected?.id || hover === r.id;
            return (
              (boxes || hot) && (
                <button
                  title={r.id + " · " + r.text}
                  aria-label={r.id + " · " + r.text}
                  aria-pressed={r.id === selected?.id}
                  key={r.id}
                  className={"region " + (hot ? "hot" : "")}
                  style={{
                    ...rect(r.bbox),
                    pointerEvents: draw ? "none" : "auto",
                  }}
                  onMouseEnter={() => onHover(r.id)}
                  onMouseLeave={() => onHover("")}
                  onClick={() => select(selected?.id === r.id ? undefined : r)}
                />
              )
            );
          })}
          {draft ? (
            <div className="region hot" style={rect(draft)} />
          ) : (
            selected &&
            !selected.id && (
              <div
                className="region hot"
                style={{ ...rect(selected.bbox), pointerEvents: "none" }}
              />
            )
          )}
        </div>
      </div>
      <div className="viewer-tools">
        <Button
          variant="ghost"
          size="icon-sm"
          title={t.selectRegion}
          aria-pressed={!draw}
          onClick={() => setDraw(false)}
        >
          <MousePointer2 />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title={t.drawRegion}
          aria-pressed={draw}
          onClick={() => setDraw(true)}
        >
          <BoxSelect />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title={t.toggleBoxes}
          aria-pressed={boxes}
          onClick={() => setBoxes(!boxes)}
        >
          <ScanLine />
        </Button>
        <em />
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={zoom <= 0.4}
          title={t.zoomOut}
          onClick={() => changeZoom(1 / 1.2)}
        >
          <Minus />
        </Button>
        <span>{Math.round(ratio * 100)}%</span>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={zoom >= 6}
          title={t.zoomIn}
          onClick={() => changeZoom(1.2)}
        >
          <Plus />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title={t.fit}
          onClick={() => {
            anchor.current = null;
            setZoom(1);
          }}
        >
          <Scan />
        </Button>
      </div>
    </div>
  );
}
