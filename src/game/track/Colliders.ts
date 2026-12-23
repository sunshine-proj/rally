/** Uniform spatial hash of static circular obstacles (trees, buildings, rocks). */
export class Colliders {
  private cells = new Map<number, number[]>();
  private data: number[] = []; // x, z, r triples

  constructor(private cellSize = 12) {}

  private key(ix: number, iz: number): number {
    return ((ix + 32768) << 16) | ((iz + 32768) & 0xffff);
  }

  add(x: number, z: number, r: number): void {
    const id = this.data.length;
    this.data.push(x, z, r);
    const c = this.cellSize;
    const x0 = Math.floor((x - r) / c);
    const x1 = Math.floor((x + r) / c);
    const z0 = Math.floor((z - r) / c);
    const z1 = Math.floor((z + r) / c);
    for (let ix = x0; ix <= x1; ix++)
      for (let iz = z0; iz <= z1; iz++) {
        const k = this.key(ix, iz);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(id);
      }
  }

  get count(): number {
    return this.data.length / 3;
  }

  /** Visit obstacles whose cells overlap a circle at (x, z) with radius r. */
  query(x: number, z: number, r: number, visit: (ox: number, oz: number, or: number) => void): void {
    const c = this.cellSize;
    const seen = new Set<number>();
    for (let ix = Math.floor((x - r) / c); ix <= Math.floor((x + r) / c); ix++)
      for (let iz = Math.floor((z - r) / c); iz <= Math.floor((z + r) / c); iz++) {
        const list = this.cells.get(this.key(ix, iz));
        if (!list) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          visit(this.data[id], this.data[id + 1], this.data[id + 2]);
        }
      }
  }
}
