// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { decimate, TRI_BUDGET, PROP_TRIS } from '../src/assets/Mint';

describe('Mint mesh decimation', () => {
  it('collapses a dense textured mesh to the budget, keeps its shape and compacts the vertex data', async () => {
    await MeshoptSimplifier.ready;
    const src = new THREE.SphereGeometry(1, 128, 96); // 24k triangles with UVs
    const before = src.index!.count / 3; expect(before).toBeGreaterThan(20000);
    src.computeBoundingBox(); const b0 = src.boundingBox!.clone();
    const out = decimate(src, 1200);
    expect(out).not.toBe(src);
    const tris = out.index!.count / 3;
    expect(tris).toBeLessThanOrEqual(1200 * 1.25); expect(tris).toBeGreaterThan(300);
    expect(out.attributes.position.count).toBeLessThan(tris * 3); // compacted: no orphan vertices
    expect(out.attributes.uv.count).toBe(out.attributes.position.count); expect(out.attributes.normal.count).toBe(out.attributes.position.count);
    out.computeBoundingBox(); const b1 = out.boundingBox!;
    expect(Math.abs(b1.max.x - b0.max.x)).toBeLessThan(0.05); expect(Math.abs(b1.min.y - b0.min.y)).toBeLessThan(0.05);
    for (let i = 0; i < out.index!.count; i++) expect(out.index!.array[i]).toBeLessThan(out.attributes.position.count);
  });
  it('leaves small meshes alone and never grows one', () => {
    const small = new THREE.BoxGeometry(1, 1, 1); const n = small.index!.count;
    expect(decimate(small, 1200)).toBe(small); expect(small.index!.count).toBe(n);
  });
  it('budgets shrink with quality', () => {
    for (const g of ['vehicles', 'animals', 'houses', 'props', 'tools'] as const) expect(TRI_BUDGET.low[g]).toBeLessThan(TRI_BUDGET.medium[g]);
    expect(PROP_TRIS.low).toBeLessThan(PROP_TRIS.medium); expect(PROP_TRIS.high).toBeLessThanOrEqual(TRI_BUDGET.high.props);
  });
});
