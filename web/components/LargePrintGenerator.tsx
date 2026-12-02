"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import type { Font } from "opentype.js";
import { zipSync } from "fflate";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { Braille3DViewer } from "@/components/Braille3DViewer";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { LargePrintPreview, formatMm } from "@/components/LargePrintPreview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { disposeBraille3DModel } from "@/lib/braille3D";
import { downloadBlob, filenameFromText } from "@/lib/download";
import {
  ColourScheme,
  DEFAULT_LARGE_PRINT_SETTINGS,
  LargePrintSettings,
  MAX_LABEL_LENGTH_MM,
  buildLargePrintMeshes,
  largePrintToGroup,
  layoutLargePrint,
  loadLargePrintFont,
  meshesToStl,
} from "@/lib/largePrint";
import { build3MF } from "@/lib/threeMF";
import { useDebouncedValue } from "@/lib/useDebouncedValue";

type LargePrintFileType = "3mf" | "stl" | "stl-zip" | "glb" | "gltf";

const FILE_TYPES: {
  value: LargePrintFileType;
  label: string;
  extension: string;
}[] = [
  { value: "3mf", label: "3MF, two colours (recommended)", extension: "3mf" },
  { value: "stl", label: "STL, one piece", extension: "stl" },
  { value: "stl-zip", label: "STL, two files (ZIP)", extension: "zip" },
  { value: "glb", label: "GLB (.glb)", extension: "glb" },
  { value: "gltf", label: "GLTF (.gltf)", extension: "gltf" },
];

const SCHEME_NAMES: Record<ColourScheme, string> = {
  "white-on-black": "white letters on black",
  "black-on-white": "black letters on white",
};

/** Advanced settings shown as sliders, all in millimetres. */
const SLIDERS: {
  key: keyof LargePrintSettings;
  label: string;
  min: number;
  max: number;
  step: number;
}[] = [
  { key: "capHeight", label: "Letter height", min: 4, max: 20, step: 0.5 },
  {
    key: "plateThickness",
    label: "Plate thickness",
    min: 0.6,
    max: 3,
    step: 0.2,
  },
  {
    key: "letterRaise",
    label: "Letters above plate",
    min: 0.4,
    max: 3,
    step: 0.2,
  },
  { key: "margin", label: "Margin", min: 1, max: 6, step: 0.5 },
];

/** "Large print (low vision)" mode: typed text to a two-colour label with raised capitals. */
export function LargePrintGenerator() {
  const [text, setText] = useState("Sink");
  const [scheme, setScheme] = useState<ColourScheme>("white-on-black");
  const [settings, setSettings] = useState<LargePrintSettings>(
    DEFAULT_LARGE_PRINT_SETTINGS,
  );
  const [fileType, setFileType] = useState<LargePrintFileType>("3mf");
  const [filenameOverride, setFilenameOverride] = useState<string | null>(null);
  const [font, setFont] = useState<Font | null>(null);
  const [fontError, setFontError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadLargePrintFont()
      .then((loaded) => !cancelled && setFont(loaded))
      .catch((error) => {
        console.error("Could not load the label font:", error);
        if (!cancelled) setFontError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const debouncedText = useDebouncedValue(text, 250);
  const debouncedSettings = useDebouncedValue(settings, 200);

  const layout = useMemo(
    () =>
      font ? layoutLargePrint(font, debouncedText, debouncedSettings) : null,
    [font, debouncedText, debouncedSettings],
  );
  const meshes = useMemo(
    () => (layout ? buildLargePrintMeshes(layout, debouncedSettings) : null),
    [layout, debouncedSettings],
  );
  const model = useMemo(
    () =>
      layout && meshes
        ? largePrintToGroup(meshes, layout, scheme)
        : new THREE.Group(),
    [layout, meshes, scheme],
  );
  // Free the GPU resources of a model once it has been replaced.
  useEffect(() => () => disposeBraille3DModel(model), [model]);

  const hasLabel = !!layout && layout.width > 0;
  const description = hasLabel
    ? `Label ${layout.text}, ${formatMm(layout.width)} by ${formatMm(layout.height)} millimetres, ${SCHEME_NAMES[scheme]}.`
    : "No label yet.";
  const tooLong = hasLabel && layout.width > MAX_LABEL_LENGTH_MM;

  const filename =
    filenameOverride ?? (filenameFromText(layout?.text ?? "") || "label");
  const extension = FILE_TYPES.find((f) => f.value === fileType)!.extension;

  const handleExport = () => {
    if (!layout || !meshes || !hasLabel) return;
    const name = filename.trim() || "label";
    try {
      if (fileType === "3mf") {
        // Filament 1 is black and filament 2 white on CFC's A1; swapping the
        // colours swaps the filaments.
        const lettersWhite = scheme === "white-on-black";
        const file = build3MF(layout.text, [
          {
            name: "Letters",
            mesh: meshes.letters,
            filament: lettersWhite ? 2 : 1,
            colour: lettersWhite ? "#FFFFFF" : "#000000",
          },
          {
            name: "Plate",
            mesh: meshes.plate,
            filament: lettersWhite ? 1 : 2,
            colour: lettersWhite ? "#000000" : "#FFFFFF",
          },
        ]);
        downloadBlob(
          new Blob([file as Uint8Array<ArrayBuffer>], {
            type: "model/3mf",
          }),
          `${name}.3mf`,
        );
      } else if (fileType === "stl") {
        downloadBlob(
          new Blob([meshesToStl([meshes.onePiece])], { type: "model/stl" }),
          `${name}.stl`,
        );
      } else if (fileType === "stl-zip") {
        const zip = zipSync({
          "plate.stl": new Uint8Array(meshesToStl([meshes.plate])),
          "letters.stl": new Uint8Array(meshesToStl([meshes.letters])),
        });
        downloadBlob(
          new Blob([zip as Uint8Array<ArrayBuffer>], {
            type: "application/zip",
          }),
          `${name}.zip`,
        );
      } else {
        new GLTFExporter().parse(
          model,
          (result) =>
            downloadBlob(
              fileType === "glb"
                ? new Blob([result as ArrayBuffer], {
                    type: "application/octet-stream",
                  })
                : new Blob([JSON.stringify(result, null, 2)], {
                    type: "application/json",
                  }),
              `${name}.${fileType}`,
            ),
          (error) => {
            console.error("An error happened during parsing", error);
            alert(
              "Failed to export 3D model. Please try again or refresh the page.",
            );
          },
          { binary: fileType === "glb" },
        );
      }
    } catch (error) {
      console.error("Export error:", error);
      alert("Failed to export 3D model. Please try again or refresh the page.");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label
          htmlFor="large-print-text"
          className="text-sm sm:text-base font-semibold"
        >
          Label text
        </Label>
        <Input
          id="large-print-text"
          lang="en"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="For example: Accessible toilet map"
          className="p-4 h-auto text-base bg-white dark:bg-gray-800"
          aria-describedby="large-print-hint large-print-warnings"
        />
        <p
          id="large-print-hint"
          className="text-sm text-gray-700 dark:text-gray-300"
        >
          One line. Letters are printed as capitals.
        </p>
        {/* Always rendered so screen readers announce new warnings. */}
        <div id="large-print-warnings" aria-live="polite">
          {(fontError || tooLong || (layout?.missing.length ?? 0) > 0) && (
            <ul className="flex flex-col gap-1 rounded-lg border border-amber-600 bg-amber-50 dark:bg-amber-950 p-3 text-sm sm:text-base text-amber-950 dark:text-amber-100">
              {fontError && (
                <li>
                  The label font could not be loaded. Check the connection and
                  reload the page.
                </li>
              )}
              {layout?.missing.map((char) => (
                <li key={char}>
                  ‘{char}’ is not in the large print font and was left out.
                </li>
              ))}
              {tooLong && (
                <li>
                  The label is {formatMm(layout.width)} mm long, longer than{" "}
                  {MAX_LABEL_LENGTH_MM} mm. It may not fit on the printer bed;
                  try shorter text.
                </li>
              )}
            </ul>
          )}
        </div>
      </div>

      <ChoiceGroup<ColourScheme>
        legend="Colours"
        name="large-print-colours"
        value={scheme}
        onChange={setScheme}
        options={[
          {
            value: "white-on-black",
            label: "White letters on black",
            description:
              "Recommended. Plate on filament 1, letters on filament 2.",
          },
          {
            value: "black-on-white",
            label: "Black letters on white",
            description: "The two filaments swapped.",
          },
        ]}
      />

      <p className="sr-only" aria-live="polite">
        {font ? description : ""}
      </p>
      {layout ? (
        <LargePrintPreview
          layout={layout}
          scheme={scheme}
          description={description}
        />
      ) : (
        !fontError && (
          <p className="rounded-lg border bg-white dark:bg-gray-800 p-3">
            Loading the label font…
          </p>
        )
      )}

      <div
        className="w-full h-72 md:h-96 sm:h-84 bg-gray-200 dark:bg-gray-800 rounded-lg overflow-hidden border"
        role="img"
        aria-label="3D preview of the large print label. You can rotate and zoom it with a mouse or touch."
      >
        <Suspense
          fallback={
            <div className="flex items-center justify-center h-full">
              Loading 3D Preview...
            </div>
          }
        >
          <Braille3DViewer model={model} />
        </Suspense>
      </div>

      <section
        aria-label="Label and file settings"
        className="flex flex-col gap-4 rounded-lg border bg-white dark:bg-gray-800 p-4"
      >
        <details>
          <summary className="cursor-pointer font-semibold">Advanced</summary>
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            {SLIDERS.map(({ key, label, min, max, step }) => (
              <div key={key}>
                <Label className="text-sm sm:text-base font-semibold flex">
                  <div>{label}: </div>
                  <div className="font-medium text-xs sm:text-base">
                    {settings[key].toFixed(1)} mm
                  </div>
                </Label>
                <div className="pt-2">
                  <Slider
                    value={[settings[key]]}
                    onValueChange={(value) =>
                      setSettings((s) => ({ ...s, [key]: value[0] ?? s[key] }))
                    }
                    min={min}
                    max={max}
                    step={step}
                    className="w-full"
                    aria-label={`${label} in millimetres`}
                  />
                </div>
              </div>
            ))}
            <div className="md:col-span-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSettings(DEFAULT_LARGE_PRINT_SETTINGS)}
              >
                Reset to CFC defaults
              </Button>
            </div>
          </div>
        </details>
        <div className="flex justify-center items-start w-full gap-2">
          <div className="flex-1">
            <Label
              htmlFor="large-print-filename"
              className="text-sm sm:text-base font-semibold"
            >
              File Name
            </Label>
            <Input
              id="large-print-filename"
              type="text"
              value={filename}
              onChange={(e) => setFilenameOverride(e.target.value)}
              placeholder="Filename"
              className="text-base w-full"
            />
          </div>
          <div className="flex-1">
            <Label
              htmlFor="large-print-file-type"
              className="text-sm sm:text-base font-semibold"
            >
              Export Format
            </Label>
            <Select
              value={fileType}
              onValueChange={(value: string) =>
                setFileType(value as LargePrintFileType)
              }
            >
              <SelectTrigger id="large-print-file-type" className="w-full">
                <SelectValue placeholder="Select format" />
              </SelectTrigger>
              <SelectContent>
                {FILE_TYPES.map((type) => (
                  <SelectItem key={type.value} value={type.value}>
                    {type.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>
      <Button
        onClick={handleExport}
        size="lg"
        className="text-base"
        disabled={!hasLabel}
      >
        Download .{extension.toUpperCase()}
        {fileType === "3mf" && " (two colours)"}
        {fileType === "stl" && " (one piece)"}
        {fileType === "stl-zip" && " (plate.stl + letters.stl)"}
      </Button>
    </div>
  );
}
