import { meshZone } from './mesher';

// Web Worker: builds zone meshes off the main thread.
self.onmessage = (e: MessageEvent<{ zx: number; zz: number; id: number }>) => {
  const { zx, zz, id } = e.data;
  const r = meshZone(zx, zz);
  const transfer: ArrayBuffer[] = [r.top.buffer as ArrayBuffer, r.colors.buffer as ArrayBuffer];
  for (const p of r.passes) if (p) transfer.push(p.pos.buffer as ArrayBuffer, p.nor.buffer as ArrayBuffer, p.layer.buffer as ArrayBuffer, p.light.buffer as ArrayBuffer, p.idx.buffer as ArrayBuffer);
  (self as unknown as Worker).postMessage({ id, result: r }, transfer);
};
