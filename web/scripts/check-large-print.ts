/**
 * Builds sample large-print labels and checks their size against the brief and
 * that every output (letters, plate, one-piece STL and the 3MF parts) is closed.
 *
 * Run: npm run check:large-print
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "opentype.js";
import { strFromU8, unzipSync } from "fflate";
import {
  Mesh,
  buildLargePrintMeshes,
  layoutLargePrint,
  meshesToStl,
} from "../lib/largePrint";
import { build3MF } from "../lib/threeMF";
import { analyzeStl } from "./stlAnalysis";

const fontFile = readFileSync(
  join(__dirname, "../public/fonts/LibreFranklin-575.ttf"),
);
const font = parse(
  fontFile.buffer.slice(
    fontFile.byteOffset,
    fontFile.byteOffset + fontFile.byteLength,
  ),
);

interface Sample {
  text: string;
  /** Expected plate length from the brief, ±0.3 mm. */
  length?: number;
  /** Expected number of counters (holes inside letters). */
  counters?: number;
  missing?: string;
}

const samples: Sample[] = [
  { text: "Sink", length: 25.1 },
  { text: "QR", length: 16.2, counters: 2 },
  { text: "Accessible toilet map", length: 118.2 },
  { text: "BOYS", counters: 3 },
  { text: "JET SPRAY" },
  { text: "ABDOPQR", counters: 8 },
  { text: "  staff  room 2, exit!" },
  { text: "Toilet नमस्ते", missing: "नमस्ते" },
];

let failed = false;
const report = (ok: boolean, line: string) => {
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  ${line}`);
};

const closed = (mesh: Mesh, shells: number, label: string) => {
  const r = analyzeStl(new DataView(meshesToStl([mesh])));
  report(
    r.openEdges === 0 &&
      r.badEdges === 0 &&
      r.volume > 0 &&
      r.shells === shells,
    `${label.padEnd(34)} tris=${r.triangles} open=${r.openEdges} bad=${r.badEdges} ` +
      `shells=${r.shells}/${shells} volume=${r.volume.toFixed(1)}mm³`,
  );
  return r.volume;
};

/** Reads the meshes back out of a 3MF and turns each into STL for the edge check. */
const meshesFrom3MF = (file: Uint8Array) => {
  const files = unzipSync(file);
  const xml = strFromU8(files["3D/Objects/object_1.model"]);
  const config = strFromU8(files["Metadata/model_settings.config"]);
  const meshes: Mesh[] = [];
  for (const object of xml.split("<object ").slice(1)) {
    const positions = [
      ...object.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g),
    ].flatMap((m) => [+m[1], +m[2], +m[3]]);
    const indices = [
      ...object.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g),
    ].flatMap((m) => [+m[1], +m[2], +m[3]]);
    meshes.push({ positions, indices });
  }
  const extruders = [
    ...config.matchAll(/<part id="\d+"[\s\S]*?key="extruder" value="(\d+)"/g),
  ].map((m) => +m[1]);
  return { meshes, extruders };
};

const zRange = (mesh: { positions: number[] }) => {
  const z = mesh.positions.filter((_, i) => i % 3 === 2);
  return [Math.min(...z), Math.max(...z)];
};

for (const sample of samples) {
  const layout = layoutLargePrint(font, sample.text);
  const meshes = buildLargePrintMeshes(layout);
  const name = `"${layout.text}"`;

  const lengthOk =
    sample.length === undefined ||
    Math.abs(layout.width - sample.length) <= 0.3;
  report(
    lengthOk && Math.abs(layout.height - 11) < 0.01,
    `${name.padEnd(24)} size ${layout.width.toFixed(2)} × ${layout.height.toFixed(2)} mm` +
      (sample.length ? ` (brief: ${sample.length} × 11)` : ""),
  );
  if (sample.counters !== undefined || sample.missing !== undefined) {
    const counters = layout.plate.length - 1;
    const missing = layout.missing.join("");
    report(
      (sample.counters === undefined || counters === sample.counters) &&
        (sample.missing === undefined || missing === sample.missing),
      `${name.padEnd(24)} counters=${counters} missing="${missing}"`,
    );
  }

  const letters = closed(
    meshes.letters,
    layout.letters.length,
    `${name} letters`,
  );
  const plate = closed(meshes.plate, 1, `${name} plate`);
  const onePiece = closed(meshes.onePiece, 1, `${name} one piece`);
  // Letters (above the plate) + plate (solid block) fill exactly the one-piece solid.
  report(
    Math.abs(letters + plate - onePiece) < 1e-3 * onePiece,
    `${name.padEnd(24)} volumes add up: ${letters.toFixed(1)} + ${plate.toFixed(1)} = ${onePiece.toFixed(1)}mm³`,
  );

  const threeMF = meshesFrom3MF(
    build3MF(layout.text, [
      { name: "Letters", mesh: meshes.letters, filament: 2, colour: "#FFFFFF" },
      { name: "Plate", mesh: meshes.plate, filament: 1, colour: "#000000" },
    ]),
  );
  report(
    threeMF.extruders.join(",") === "2,1" && threeMF.meshes.length === 2,
    `${name.padEnd(24)} 3MF parts=${threeMF.meshes.length} filaments=${threeMF.extruders.join(",")}`,
  );
  closed(threeMF.meshes[0], layout.letters.length, `${name} 3MF letters`);
  closed(threeMF.meshes[1], 1, `${name} 3MF plate`);
  // One filament change: the plate ends where the letters start.
  report(
    zRange(meshes.plate)[1] === zRange(meshes.letters)[0],
    `${name.padEnd(24)} plate z ${zRange(meshes.plate).join("–")}, letters z ${zRange(meshes.letters).join("–")}`,
  );
}

process.exit(failed ? 1 : 0);
