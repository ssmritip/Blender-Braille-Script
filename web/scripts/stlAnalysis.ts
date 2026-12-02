/**
 * Checks a binary STL for closed, correctly oriented solids: every directed edge
 * a->b must have exactly one b->a. Also counts separate shells and the volume.
 */
export function analyzeStl(stl: DataView) {
  const count = stl.getUint32(80, true);
  const key = (o: number) =>
    [0, 4, 8].map((d) => stl.getFloat32(o + d, true).toFixed(4)).join(",");
  const edges = new Map<string, number>();
  const vertexId = new Map<string, number>();
  const id = (k: string) => {
    if (!vertexId.has(k)) vertexId.set(k, vertexId.size);
    return vertexId.get(k)!;
  };
  const parent: number[] = [];
  const find = (a: number): number =>
    parent[a] === a ? a : (parent[a] = find(parent[a]));
  const union = (a: number, b: number) => (parent[find(a)] = find(b));
  let volume = 0;

  for (let t = 0; t < count; t++) {
    const base = 84 + t * 50 + 12;
    const v = [0, 1, 2].map((n) => id(key(base + n * 12)));
    v.forEach((x) => parent[x] ?? (parent[x] = x));
    union(v[0], v[1]);
    union(v[1], v[2]);
    for (let e = 0; e < 3; e++) {
      const a = v[e];
      const b = v[(e + 1) % 3];
      // Directed edge: in a closed, consistently oriented mesh each a->b has exactly one b->a.
      const k = `${a}>${b}`;
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
    const p = [0, 1, 2].map((n) =>
      [0, 4, 8].map((d) => stl.getFloat32(base + n * 12 + d, true)),
    );
    volume +=
      (p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) -
        p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) +
        p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])) /
      6;
  }

  let openEdges = 0;
  let badEdges = 0;
  for (const [k, n] of edges) {
    const [a, b] = k.split(">");
    const reverse = edges.get(`${b}>${a}`) ?? 0;
    if (reverse === 0) openEdges++;
    else if (n !== 1 || reverse !== 1) badEdges++;
  }
  const shells = new Set(parent.map((_, i) => find(i))).size;
  return { triangles: count, openEdges, badEdges, shells, volume };
}
