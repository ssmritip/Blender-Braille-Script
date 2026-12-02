import { strToU8, zipSync } from "fflate";
import type { Mesh } from "./largePrint";

/**
 * Minimal 3MF writer for multi-colour prints in Bambu Studio.
 *
 * The layout copies Bambu Studio's own project files (CFC's "1. ENGLISH TEXTS.3mf"):
 * one object made of parts stored in 3D/Objects/object_1.model, and
 * Metadata/model_settings.config giving each part its filament ("extruder").
 * Standard 3MF base materials carry the colours for other slicers.
 */
export interface ThreeMFPart {
  name: string;
  mesh: Mesh;
  /** Filament slot, starting at 1. */
  filament: number;
  /** sRGB colour like "#FFFFFF". */
  colour: string;
}

// The Bambu Lab A1 bed is 256 × 256 mm; the label is placed in the middle.
const BED_CENTRE = 128;

const MODEL_NS = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";
const PRODUCTION_NS =
  "http://schemas.microsoft.com/3dmanufacturing/production/2015/06";
const BAMBU_NS = "http://schemas.bambulab.com/package/2021";
const MODEL_REL =
  "http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel";
const OBJECTS_PATH = "/3D/Objects/object_1.model";

const escapeXml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const num = (n: number) => String(Math.round(n * 1e6) / 1e6);

const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () =>
        Math.floor(Math.random() * 16).toString(16),
      );

/**
 * Builds a .3mf file with one object named `objectName`, one part per entry in
 * `parts`. Meshes are in millimetres, Z up; the object is centred on the bed.
 */
export function build3MF(objectName: string, parts: ThreeMFPart[]): Uint8Array {
  // Centre the parts (together) on the origin in X and Y; keep Z.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { mesh } of parts) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      minX = Math.min(minX, mesh.positions[i]);
      maxX = Math.max(maxX, mesh.positions[i]);
      minY = Math.min(minY, mesh.positions[i + 1]);
      maxY = Math.max(maxY, mesh.positions[i + 1]);
    }
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  // Resource ids: parts 1..n and their materials in the objects file, the assembly after them.
  const materialsId = parts.length + 1;
  const assemblyId = parts.length + 2;
  const name = escapeXml(objectName);
  const date = new Date().toISOString().slice(0, 10);

  const objectsXml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<model unit="millimeter" xml:lang="en-US" xmlns="${MODEL_NS}" xmlns:BambuStudio="${BAMBU_NS}" xmlns:p="${PRODUCTION_NS}" requiredextensions="p">`,
    ` <metadata name="BambuStudio:3mfVersion">1</metadata>`,
    ` <resources>`,
    `  <basematerials id="${materialsId}">`,
    ...parts.map(
      (part) =>
        `   <base name="${escapeXml(part.name)}" displaycolor="${part.colour.toUpperCase()}FF"/>`,
    ),
    `  </basematerials>`,
  ];
  parts.forEach((part, i) => {
    const { positions, indices } = part.mesh;
    objectsXml.push(
      `  <object id="${i + 1}" p:UUID="${uuid()}" type="model" pid="${materialsId}" pindex="${i}">`,
      `   <mesh>`,
      `    <vertices>`,
    );
    for (let v = 0; v < positions.length; v += 3) {
      objectsXml.push(
        `     <vertex x="${num(positions[v] - cx)}" y="${num(positions[v + 1] - cy)}" z="${num(positions[v + 2])}"/>`,
      );
    }
    objectsXml.push(`    </vertices>`, `    <triangles>`);
    for (let t = 0; t < indices.length; t += 3) {
      objectsXml.push(
        `     <triangle v1="${indices[t]}" v2="${indices[t + 1]}" v3="${indices[t + 2]}"/>`,
      );
    }
    objectsXml.push(`    </triangles>`, `   </mesh>`, `  </object>`);
  });
  objectsXml.push(` </resources>`, ` <build/>`, `</model>`);

  const identity = "1 0 0 0 1 0 0 0 1 0 0 0";
  const placement = `1 0 0 0 1 0 0 0 1 ${BED_CENTRE} ${BED_CENTRE} 0`;
  const rootXml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<model unit="millimeter" xml:lang="en-US" xmlns="${MODEL_NS}" xmlns:BambuStudio="${BAMBU_NS}" xmlns:p="${PRODUCTION_NS}" requiredextensions="p">`,
    ` <metadata name="Application">BambuStudio-02.09.01.70</metadata>`,
    ` <metadata name="BambuStudio:3mfVersion">1</metadata>`,
    ` <metadata name="CreationDate">${date}</metadata>`,
    ` <metadata name="Designer">Tactil (tactile.chainforchange.org.np)</metadata>`,
    ` <metadata name="Title">${name}</metadata>`,
    ` <resources>`,
    `  <object id="${assemblyId}" p:UUID="${uuid()}" type="model">`,
    `   <components>`,
    ...parts.map(
      (_, i) =>
        `    <component p:path="${OBJECTS_PATH}" objectid="${i + 1}" p:UUID="${uuid()}" transform="${identity}"/>`,
    ),
    `   </components>`,
    `  </object>`,
    ` </resources>`,
    ` <build p:UUID="${uuid()}">`,
    `  <item objectid="${assemblyId}" p:UUID="${uuid()}" transform="${placement}" printable="1"/>`,
    ` </build>`,
    `</model>`,
  ];

  const settingsXml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<config>`,
    `  <object id="${assemblyId}">`,
    `    <metadata key="name" value="${name}"/>`,
    `    <metadata key="extruder" value="${parts[parts.length - 1]?.filament ?? 1}"/>`,
    ...parts.flatMap((part, i) => [
      `    <part id="${i + 1}" subtype="normal_part">`,
      `      <metadata key="name" value="${escapeXml(part.name)}"/>`,
      `      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>`,
      `      <metadata key="extruder" value="${part.filament}"/>`,
      `      <mesh_stat face_count="${part.mesh.indices.length / 3}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>`,
      `    </part>`,
    ]),
    `  </object>`,
    `  <plate>`,
    `    <metadata key="plater_id" value="1"/>`,
    `    <metadata key="plater_name" value=""/>`,
    `    <metadata key="locked" value="false"/>`,
    `    <model_instance>`,
    `      <metadata key="object_id" value="${assemblyId}"/>`,
    `      <metadata key="instance_id" value="0"/>`,
    `      <metadata key="identify_id" value="1"/>`,
    `    </model_instance>`,
    `  </plate>`,
    `  <assemble>`,
    `   <assemble_item object_id="${assemblyId}" instance_id="0" transform="${placement}" offset="0 0 0" />`,
    `  </assemble>`,
    `</config>`,
  ];

  const contentTypes = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`,
    ` <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`,
    ` <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>`,
    ` <Default Extension="config" ContentType="application/xml"/>`,
    `</Types>`,
  ];
  const rootRels = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`,
    ` <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="${MODEL_REL}"/>`,
    `</Relationships>`,
  ];
  const modelRels = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`,
    ` <Relationship Target="${OBJECTS_PATH}" Id="rel-1" Type="${MODEL_REL}"/>`,
    `</Relationships>`,
  ];

  const file = (lines: string[]) => strToU8(lines.join("\n") + "\n");
  return zipSync({
    "[Content_Types].xml": file(contentTypes),
    "_rels/.rels": file(rootRels),
    "3D/3dmodel.model": file(rootXml),
    "3D/_rels/3dmodel.model.rels": file(modelRels),
    [OBJECTS_PATH.slice(1)]: file(objectsXml),
    "Metadata/model_settings.config": file(settingsXml),
  });
}
