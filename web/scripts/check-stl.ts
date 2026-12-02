/**
 * Generates sample labels and checks that every exported STL is made of closed,
 * correctly oriented solids (no open edges, no non-manifold edges).
 *
 * Run: npm run check:stl
 */
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { generateBraille3DModel, ModelVariant } from "../lib/braille3D";
import { LanguageId, translateText, wrapLines } from "../lib/braille/translate";
import { Cell, FULL_CELL, dots } from "../lib/braille/cells";
import { analyzeStl } from "./stlAnalysis";

interface Sample {
  name: string;
  lines: Cell[][];
  expectDots?: number;
}

const text = (t: string, lang: LanguageId = "en") =>
  wrapLines(translateText(t, lang).lines, 40);

const samples: Sample[] = [
  { name: "English 'Tactil.'", lines: text("Tactil."), expectDots: 20 },
  {
    name: "Eight backslashes",
    lines: text("\\\\\\\\\\\\\\\\"),
    expectDots: 48,
  },
  {
    name: "Custom cells [1-2-5] ⠿",
    lines: text("[1-2-5] ⠿ [36]"),
    expectDots: 11,
  },
  {
    name: "Multi-line + wrap",
    lines: wrapLines(translateText("Hello World 2026\nline two").lines, 10),
  },
  { name: "Nepali", lines: text("नमस्ते क्षमा ज्ञान १२३") },
  { name: "Spanish '¡Hola, Año!'", lines: text("¡Hola, Año!", "es") },
  {
    name: "Dot keyboard cells",
    lines: wrapLines(
      [[dots(1), 0, dots(1, 2), FULL_CELL, 0, 0, dots(3, 6)]],
      40,
    ),
    expectDots: 11,
  },
];

let failed = false;
for (const sample of samples) {
  for (const variant of ["print-ready", "standard"] as ModelVariant[]) {
    const model = generateBraille3DModel(sample.lines, { variant });
    model.updateMatrixWorld(true);
    const stl = new STLExporter().parse(model, { binary: true }) as DataView;
    const r = analyzeStl(stl);
    const dotCount = sample.lines
      .flat()
      .reduce((n, c) => n + (c.toString(2).split("1").length - 1), 0);
    const expectedShells = variant === "standard" ? 1 + dotCount : 1;
    const ok =
      r.openEdges === 0 &&
      r.badEdges === 0 &&
      r.volume > 0 &&
      r.shells === expectedShells &&
      (sample.expectDots === undefined || sample.expectDots === dotCount);
    if (!ok) failed = true;
    console.log(
      `${ok ? "PASS" : "FAIL"}  ${sample.name.padEnd(26)} ${variant.padEnd(11)} ` +
        `dots=${dotCount} tris=${r.triangles} open=${r.openEdges} bad=${r.badEdges} ` +
        `shells=${r.shells}/${expectedShells} volume=${r.volume.toFixed(1)}mm³`,
    );
  }
}

process.exit(failed ? 1 : 0);
