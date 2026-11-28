/**
 * Gallery thumbnails, rendered by a compile worker of their own so they never hold up the
 * editor's. Results are SVG data URIs for <img>: as separate documents, their symbol ids
 * can't collide with the preview's (every render numbers its icons from icon-0).
 */
import type { CompileResponse } from "./compiler.ts";
import { createCompileWorker } from "./compiler.ts";

let worker: Worker | undefined;
let nextId = 0;
const waiting = new Map<number, (svg: string | undefined) => void>();
const cache = new Map<string, Promise<string | undefined>>();

function getWorker(): Worker {
  if (!worker) {
    worker = createCompileWorker();
    worker.onmessage = (e: MessageEvent<CompileResponse>) => {
      const done = waiting.get(e.data?.id);
      if (!done) return;
      waiting.delete(e.data.id);
      done(e.data.svg);
    };
  }
  return worker;
}

export function thumbnail(text: string): Promise<string | undefined> {
  let p = cache.get(text);
  if (!p) {
    p = new Promise<string | undefined>((resolve) => {
      const id = nextId++;
      waiting.set(id, resolve);
      getWorker().postMessage({ id, text });
    }).then((svg) =>
      svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined,
    );
    cache.set(text, p);
  }
  return p;
}

/** Free the worker (and its copy of the layout engine); cached thumbnails are kept. */
export function releaseThumbnailWorker() {
  if (waiting.size > 0) return;
  worker?.terminate();
  worker = undefined;
}
