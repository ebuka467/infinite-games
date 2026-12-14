/// <reference lib="webworker" />
/** Terrain worker: owns its own deterministic Terrain copy and meshes chunks off the main thread. */
import { buildCityPlan } from './CityPlan';
import { Terrain } from './Terrain';
import { buildChunk } from './ChunkBuilder';

const terrain = new Terrain(buildCityPlan());
const ctx = self as unknown as DedicatedWorkerGlobalScope;

export interface ChunkRequest { type: 'chunk'; id: number; cx: number; cz: number; res: number; scatter: boolean }

ctx.onmessage = (e: MessageEvent<ChunkRequest>) => {
  const m = e.data;
  if (m.type === 'chunk') {
    const data = buildChunk(terrain, m.cx, m.cz, m.res, m.scatter);
    ctx.postMessage({ type: 'chunk', id: m.id, ...data }, [data.positions.buffer, data.normals.buffer, data.colors.buffer, data.splatA.buffer, data.splatB.buffer, data.indices.buffer, data.heights.buffer, data.scatter.buffer]);
  }
};
ctx.postMessage({ type: 'ready' });
