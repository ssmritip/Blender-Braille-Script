"use client";

import { useState } from "react";
import {
  ColourScheme,
  LargePrintLayout,
  Ring,
  colourOf,
} from "@/lib/largePrint";
import { Button } from "./ui/button";

interface LargePrintPreviewProps {
  layout: LargePrintLayout;
  scheme: ColourScheme;
  /** Spoken description, e.g. "Label SINK, 25.1 by 11 millimetres, white letters on black." */
  description: string;
}

const ZOOM_LEVELS = [1, 1.5, 2, 3, 4];

/** Formats millimetres for display: one decimal, without a trailing ".0". */
export const formatMm = (mm: number) => String(Math.round(mm * 10) / 10);

/** True-colour 2D drawing of the label, drawn to scale from the same outlines as the 3D model. */
export function LargePrintPreview({
  layout,
  scheme,
  description,
}: LargePrintPreviewProps) {
  const [zoomIndex, setZoomIndex] = useState(0);
  const zoom = ZOOM_LEVELS[zoomIndex];
  const { width, height } = layout;

  // SVG y points down; the layout's y points up.
  const ringPath = (ring: Ring) =>
    ring
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"}${p.x.toFixed(3)} ${(height - p.y).toFixed(3)}`,
      )
      .join("") + "Z";
  const lettersPath = layout.letters
    .map((polygon) => [polygon.outer, ...polygon.holes].map(ringPath).join(""))
    .join("");

  return (
    <section
      aria-label="Large print preview"
      className="rounded-lg border bg-white dark:bg-gray-800 p-3 flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm sm:text-base font-semibold">
          Label preview{" "}
          {width > 0 && (
            <span className="font-normal text-gray-700 dark:text-gray-300">
              ({formatMm(width)} × {formatMm(height)} mm)
            </span>
          )}
        </h2>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}
            disabled={zoomIndex === 0}
            aria-label="Zoom out"
          >
            −
          </Button>
          <span className="text-sm tabular-nums" aria-live="polite">
            <span className="sr-only">Zoom </span>
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setZoomIndex((i) => Math.min(ZOOM_LEVELS.length - 1, i + 1))
            }
            disabled={zoomIndex === ZOOM_LEVELS.length - 1}
            aria-label="Zoom in"
          >
            +
          </Button>
        </div>
      </div>
      {width === 0 ? (
        <p className="text-gray-700 dark:text-gray-300">
          Type the label text to see the label.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md bg-gray-200 dark:bg-gray-700 p-3">
          <svg
            role="img"
            aria-label={description}
            viewBox={`0 0 ${width} ${height}`}
            style={{ width: `${zoom * 100}%` }}
            className="block h-auto max-w-none"
          >
            <rect
              width={width}
              height={height}
              fill={colourOf(scheme, "plate")}
              stroke="#6b7280"
              strokeWidth={0.15}
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={lettersPath}
              fill={colourOf(scheme, "letters")}
              fillRule="evenodd"
            />
          </svg>
        </div>
      )}
    </section>
  );
}
