import * as THREE from "three";
import { Font, PathCommand, parse as parseFont } from "opentype.js";
import * as ClipperLib from "clipper-lib";

/**
 * Large-print (low vision) labels: capital letters raised on a plate, built from
 * font outlines. Everything is in millimetres, Z up, with the plate's underside at
 * Z = 0 and its bottom-left corner at the origin.
 *
 * Defaults copied from CFC's 24 hand-made labels (see "Tactile English Label
 * Generator" brief, 1 Dec 2026).
 */
export interface LargePrintSettings {
  /** Height of the capital letters. */
  capHeight: number;
  /** Horizontal scale of the letter outlines only (Libre Franklin is ~6% wider than Franklin Gothic). */
  widthScale: number;
  /** Gap between words, from the end of one word's advance to the next word. */
  wordSpace: number;
  /** Plate margin around the letters on every side. */
  margin: number;
  plateThickness: number;
  /** How far the letters stand above the plate. */
  letterRaise: number;
}

export const DEFAULT_LARGE_PRINT_SETTINGS: LargePrintSettings = {
  capHeight: 7.0,
  widthScale: 0.94,
  wordSpace: 2.6,
  margin: 2.0,
  plateThickness: 1.0,
  letterRaise: 1.0,
};

/** The Bambu Lab A1 bed is 256 mm wide; longer labels get a warning. */
export const MAX_LABEL_LENGTH_MM = 250;

export const LARGE_PRINT_FONT_URL = "/fonts/LibreFranklin-575.ttf";

// Font outlines are clipped on an integer grid of 0.1 µm.
const CLIPPER_SCALE = 1e4;
// Largest gap between a flattened curve and the real curve.
const CURVE_TOLERANCE_MM = 0.005;
// Glyph parts that reach past the cap height or below the baseline (Q's tail,
// commas) keep at least this much plate around them.
const MIN_EDGE_MM = 0.5;

export interface Vec2 {
  x: number;
  y: number;
}
export type Ring = Vec2[];
/** A filled region: one outer ring and its holes. Rings never repeat their first point. */
export interface Polygon {
  outer: Ring;
  holes: Ring[];
}

export interface LargePrintLayout {
  /** The text as printed: capitals, single spaces, unsupported characters removed. */
  text: string;
  letters: Polygon[];
  /** The plate with letter-shaped holes cut out (counters of O, A, ... are islands). */
  plate: Polygon[];
  width: number;
  height: number;
  /** Characters the font cannot draw; they are left out of the label. */
  missing: string[];
}

export interface Mesh {
  positions: number[];
  indices: number[];
}

export interface LargePrintMeshes {
  /** Letters from the plate's top face up. */
  letters: Mesh;
  /** The plate as one solid block. */
  plate: Mesh;
  /** Plate and letters as one closed solid, for one-colour printing. */
  onePiece: Mesh;
}

let fontPromise: Promise<Font> | null = null;

/** Loads the label font once (browser only). */
export function loadLargePrintFont(): Promise<Font> {
  fontPromise ??= fetch(LARGE_PRINT_FONT_URL)
    .then((response) => {
      if (!response.ok)
        throw new Error(`Font request failed: ${response.status}`);
      return response.arrayBuffer();
    })
    .then((buffer) => parseFont(buffer))
    .catch((error) => {
      fontPromise = null; // allow a retry
      throw error;
    });
  return fontPromise;
}

const signedArea = (ring: Ring) => {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
};

/** The ring in counter-clockwise (ccw = true) or clockwise order. */
const oriented = (ring: Ring, ccw: boolean) =>
  signedArea(ring) > 0 === ccw ? ring : [...ring].reverse();

/** Flattens opentype.js path commands into closed integer contours (y flipped to point up). */
function flattenPath(
  commands: PathCommand[],
  widthScale: number,
  out: ClipperLib.Paths,
) {
  let contour: ClipperLib.Path = [];
  let px = 0;
  let py = 0;
  const push = (x: number, y: number) => {
    contour.push({
      X: Math.round(x * widthScale * CLIPPER_SCALE),
      Y: Math.round(-y * CLIPPER_SCALE),
    });
    px = x;
    py = y;
  };
  const close = () => {
    if (contour.length >= 3) out.push(contour);
    contour = [];
  };
  const steps = (deviation: number) =>
    Math.min(
      64,
      Math.max(1, Math.ceil(Math.sqrt(deviation / CURVE_TOLERANCE_MM))),
    );

  for (const c of commands) {
    switch (c.type) {
      case "M":
        close();
        push(c.x, c.y);
        break;
      case "L":
        push(c.x, c.y);
        break;
      case "Q": {
        const [x0, y0] = [px, py];
        const n = steps(
          Math.hypot(x0 - 2 * c.x1 + c.x, y0 - 2 * c.y1 + c.y) / 4,
        );
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const u = 1 - t;
          push(
            u * u * x0 + 2 * u * t * c.x1 + t * t * c.x,
            u * u * y0 + 2 * u * t * c.y1 + t * t * c.y,
          );
        }
        break;
      }
      case "C": {
        const [x0, y0] = [px, py];
        const n = steps(
          (Math.max(
            Math.hypot(x0 - 2 * c.x1 + c.x2, y0 - 2 * c.y1 + c.y2),
            Math.hypot(c.x1 - 2 * c.x2 + c.x, c.y1 - 2 * c.y2 + c.y),
          ) *
            3) /
            4,
        );
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const u = 1 - t;
          push(
            u * u * u * x0 +
              3 * u * u * t * c.x1 +
              3 * u * t * t * c.x2 +
              t * t * t * c.x,
            u * u * u * y0 +
              3 * u * u * t * c.y1 +
              3 * u * t * t * c.y2 +
              t * t * t * c.y,
          );
        }
        break;
      }
      case "Z":
        close();
        break;
    }
  }
  close();

  // Drop a closing point that repeats the start (TrueType contours often end on it).
  for (const path of out) {
    const first = path[0];
    const last = path[path.length - 1];
    if (path.length > 1 && first.X === last.X && first.Y === last.Y) path.pop();
  }
}

/** Lays out one line of capital letters and the plate around them. */
export function layoutLargePrint(
  font: Font,
  input: string,
  settings: LargePrintSettings = DEFAULT_LARGE_PRINT_SETTINGS,
): LargePrintLayout {
  const { capHeight, widthScale, wordSpace, margin } = settings;
  const upper = input.toUpperCase();

  const missing: string[] = [];
  for (const char of upper) {
    if (/\s/.test(char) || missing.includes(char)) continue;
    if (font.charToGlyph(char).index === 0) missing.push(char);
  }
  const words = [...upper]
    .filter((char) => !missing.includes(char))
    .join("")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const text = words.join(" ");

  const empty: LargePrintLayout = {
    text,
    letters: [],
    plate: [],
    width: 0,
    height: 0,
    missing,
  };
  if (words.length === 0) return empty;

  // Size by capital height, not font size: mm per font unit = capHeight / height of "H".
  const capUnits = font.charToGlyph("H").getBoundingBox().y2;
  const fontSize = (font.unitsPerEm * capHeight) / capUnits;

  const contours: ClipperLib.Paths = [];
  let x = 0; // mm, after the width scale
  for (const word of words) {
    const path = font.getPath(word, x / widthScale, 0, fontSize, {
      kerning: true,
    });
    flattenPath(path.commands, widthScale, contours);
    x +=
      font.getAdvanceWidth(word, fontSize, { kerning: true }) * widthScale +
      wordSpace;
  }

  // Join every outline (overlapping contours, touching letter pairs) into clean regions.
  // Strictly simple: no region touches itself, which keeps the triangulation clean.
  const clipper = new ClipperLib.Clipper();
  clipper.StrictlySimple = true;
  clipper.AddPaths(contours, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctUnion,
    tree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  );

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const visit = (node: ClipperLib.PolyNode) => {
    for (const child of node.Childs()) {
      for (const p of child.Contour()) {
        minX = Math.min(minX, p.X);
        maxX = Math.max(maxX, p.X);
        minY = Math.min(minY, p.Y);
        maxY = Math.max(maxY, p.Y);
      }
      visit(child);
    }
  };
  visit(tree);
  if (minX === Infinity) return empty; // only blank glyphs

  const inkMinY = minY / CLIPPER_SCALE;
  const inkMaxY = maxY / CLIPPER_SCALE;
  const x0 = minX / CLIPPER_SCALE - margin;
  const x1 = maxX / CLIPPER_SCALE + margin;
  const y0 = Math.min(-margin, inkMinY - MIN_EDGE_MM);
  const y1 = Math.max(capHeight + margin, inkMaxY + MIN_EDGE_MM);

  // Every ring is converted once, so the letters and the plate share exact coordinates.
  const rings = new Map<ClipperLib.PolyNode, Ring>();
  const ringOf = (node: ClipperLib.PolyNode) => {
    let ring = rings.get(node);
    if (!ring) {
      ring = node.Contour().map((p) => ({
        x: p.X / CLIPPER_SCALE - x0,
        y: p.Y / CLIPPER_SCALE - y0,
      }));
      rings.set(node, ring);
    }
    return ring;
  };

  const width = x1 - x0;
  const height = y1 - y0;
  const letters: Polygon[] = [];
  const plateHoles: Ring[] = [];
  const plate: Polygon[] = [];

  // Tree levels alternate: letter outline, counter (hole), letter inside a counter, ...
  const addOuters = (nodes: ClipperLib.PolyNode[], holesOfParent: Ring[]) => {
    for (const outer of nodes) {
      const counters = outer.Childs();
      letters.push({ outer: ringOf(outer), holes: counters.map(ringOf) });
      holesOfParent.push(ringOf(outer));
      for (const counter of counters) {
        // Inside a counter the plate shows through, as an island.
        const island: Polygon = { outer: ringOf(counter), holes: [] };
        plate.push(island);
        addOuters(counter.Childs(), island.holes);
      }
    }
  };
  addOuters(tree.Childs(), plateHoles);

  const rectangle: Ring = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  plate.unshift({ outer: rectangle, holes: plateHoles });

  return { text, letters, plate, width, height, missing };
}

class MeshBuilder {
  positions: number[] = [];
  indices: number[] = [];
  private lookup = new Map<string, number>();

  /** Identical coordinates always map to one vertex, which closes the seams. */
  vertex(x: number, y: number, z: number) {
    const key = `${x},${y},${z}`;
    let index = this.lookup.get(key);
    if (index === undefined) {
      index = this.positions.length / 3;
      this.positions.push(x, y, z);
      this.lookup.set(key, index);
    }
    return index;
  }

  /** Flat face of a polygon at height z, facing up or down. */
  cap(polygon: Polygon, z: number, up: boolean) {
    const toVector = (ring: Ring) =>
      ring.map((p) => new THREE.Vector2(p.x, p.y));
    const faces = THREE.ShapeUtils.triangulateShape(
      toVector(polygon.outer),
      polygon.holes.map(toVector),
    );
    const points = [polygon.outer, ...polygon.holes].flat();
    for (const [a, b, c] of faces) {
      const [pa, pb, pc] = [points[a], points[b], points[c]];
      const ccw =
        (pb.x - pa.x) * (pc.y - pa.y) - (pb.y - pa.y) * (pc.x - pa.x) > 0;
      const ia = this.vertex(pa.x, pa.y, z);
      const ib = this.vertex(pb.x, pb.y, z);
      const ic = this.vertex(pc.x, pc.y, z);
      if (ccw === up) this.indices.push(ia, ib, ic);
      else this.indices.push(ia, ic, ib);
    }
  }

  /** Side wall along a ring; the solid lies on the ring's left (outer rings ccw, holes cw). */
  wall(ring: Ring, z0: number, z1: number) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      const p0 = this.vertex(p.x, p.y, z0);
      const q0 = this.vertex(q.x, q.y, z0);
      const q1 = this.vertex(q.x, q.y, z1);
      const p1 = this.vertex(p.x, p.y, z1);
      this.indices.push(p0, q0, q1, p0, q1, p1);
    }
  }

  /** Walls of a polygon's outline and holes. */
  walls(polygon: Polygon, z0: number, z1: number) {
    this.wall(oriented(polygon.outer, true), z0, z1);
    for (const hole of polygon.holes) this.wall(oriented(hole, false), z0, z1);
  }

  prism(polygon: Polygon, z0: number, z1: number) {
    this.cap(polygon, z0, false);
    this.cap(polygon, z1, true);
    this.walls(polygon, z0, z1);
  }

  build(): Mesh {
    return { positions: this.positions, indices: this.indices };
  }
}

/**
 * Builds closed solids for the label. The plate is one solid block and the
 * letters stand on its top face, so a two-colour print changes filament once:
 * every plate layer in one colour, then every letter layer in the other.
 */
export function buildLargePrintMeshes(
  layout: LargePrintLayout,
  settings: LargePrintSettings = DEFAULT_LARGE_PRINT_SETTINGS,
): LargePrintMeshes {
  const plateTop = settings.plateThickness;
  const letterTop = settings.plateThickness + settings.letterRaise;

  const letters = new MeshBuilder();
  for (const polygon of layout.letters)
    letters.prism(polygon, plateTop, letterTop);

  const plate = new MeshBuilder();
  if (layout.plate.length > 0) {
    plate.prism({ outer: layout.plate[0].outer, holes: [] }, 0, plateTop);
  }

  // One piece: a full plate with the letters standing on it. The plate's top face
  // (with letter-shaped holes) shares its hole edges with the letters' walls.
  const onePiece = new MeshBuilder();
  if (layout.plate.length > 0) {
    const rectangle = layout.plate[0];
    onePiece.cap({ outer: rectangle.outer, holes: [] }, 0, false);
    onePiece.wall(oriented(rectangle.outer, true), 0, plateTop);
    for (const polygon of layout.plate) onePiece.cap(polygon, plateTop, true);
    for (const polygon of layout.letters) {
      onePiece.walls(polygon, plateTop, letterTop);
      onePiece.cap(polygon, letterTop, true);
    }
  }

  return {
    letters: letters.build(),
    plate: plate.build(),
    onePiece: onePiece.build(),
  };
}

/** Binary STL of one or more meshes (millimetres, Z up). */
export function meshesToStl(meshes: Mesh[]): ArrayBuffer {
  const count = meshes.reduce((n, m) => n + m.indices.length / 3, 0);
  const buffer = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buffer);
  view.setUint32(80, count, true);
  let offset = 84;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (const { positions, indices } of meshes) {
    for (let i = 0; i < indices.length; i += 3) {
      a.fromArray(positions, indices[i] * 3);
      b.fromArray(positions, indices[i + 1] * 3);
      c.fromArray(positions, indices[i + 2] * 3);
      normal.subVectors(b, a).cross(c.clone().sub(a)).normalize();
      for (const v of [normal, a, b, c]) {
        view.setFloat32(offset, v.x, true);
        view.setFloat32(offset + 4, v.y, true);
        view.setFloat32(offset + 8, v.z, true);
        offset += 12;
      }
      offset += 2; // attribute byte count
    }
  }
  return buffer;
}

/**
 * Preview colours only. The file just says which part is filament 1 (plate)
 * and filament 2 (letters); the real colours are the filaments in the printer.
 */
export const LABEL_COLOURS = { plate: "#1a1a1a", letters: "#f5f5f5" } as const;

/**
 * Three.js group for the 3D preview and GLB/GLTF export: the label lying flat
 * (Y up), centred on the origin, in the preview colours.
 */
export function largePrintToGroup(
  meshes: LargePrintMeshes,
  layout: LargePrintLayout,
): THREE.Group {
  const group = new THREE.Group();
  for (const part of ["plate", "letters"] as const) {
    const { positions, indices } = meshes[part];
    if (indices.length === 0) continue;
    const indexed = new THREE.BufferGeometry();
    indexed.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    indexed.setIndex(indices);
    // Flat shading: every face gets its own normal.
    const geometry = indexed.toNonIndexed();
    indexed.dispose();
    geometry.computeVertexNormals();
    geometry.translate(-layout.width / 2, -layout.height / 2, 0);
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: LABEL_COLOURS[part],
        metalness: 0,
        roughness: 0.8,
      }),
    );
    mesh.name = part === "plate" ? "Plate" : "Letters";
    group.add(mesh);
  }
  // Z-up label to the Y-up scene: the label's top edge points away from the viewer.
  group.rotateX(-Math.PI / 2);
  return group;
}
