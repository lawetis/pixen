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
      if (!e.contentRect.width) return;
      setScale(
        Math.min(
          (e.contentRect.width - 56) / width,
          (e.contentRect.height - 56) / height,
          1,
        ),
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [width, height]);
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
  function changeZoom(factor: number) {
    setZoom((z) => Math.max(0.4, Math.min(6, z * factor)));
  }
  return (
    <>
      <div
        className="viewport"
        ref={surface}
        onWheel={(e) => {
          if (e.ctrlKey) {
            e.preventDefault();
            changeZoom(e.deltaY < 0 ? 1.2 : 1 / 1.2);
          }
        }}
      >
        <div
          className="frame"
          style={{
            width: width * ratio,
            height: height * ratio,
            cursor: draw ? "crosshair" : "default",
          }}
          onPointerDown={(e) => {
            if (!draw) {
              if (e.target === e.currentTarget) select();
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
                  key={r.id}
                  className={"region " + (hot ? "hot" : "")}
                  style={{
                    ...rect(r.bbox),
                    pointerEvents: draw ? "none" : "auto",
                  }}
                  onMouseEnter={() => onHover(r.id)}
                  onMouseLeave={() => onHover("")}
                  onClick={() => select(r)}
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
          title={t.zoomOut}
          onClick={() => changeZoom(1 / 1.2)}
        >
          <Minus />
        </Button>
        <span>{Math.round(ratio * 100)}%</span>
        <Button
          variant="ghost"
          size="icon-sm"
          title={t.zoomIn}
          onClick={() => changeZoom(1.2)}
        >
          <Plus />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title={t.fit}
          onClick={() => setZoom(1)}
        >
          <Scan />
        </Button>
      </div>
    </>
  );
}
