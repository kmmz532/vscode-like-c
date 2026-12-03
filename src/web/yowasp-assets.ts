// YoWASP fetches its assets relative to its module URL. The extension host reads
// them through workspace.fs so the same worker can run from a blob URL.
const origin = "https://likec-assets.invalid";
const resources = new Map<string, ArrayBuffer>();
const fetchResource = globalThis.fetch.bind(globalThis);

globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== origin) return fetchResource(input, init);
  const name = url.pathname.slice(1);
  const bytes = resources.get(name);
  if (!bytes) return Promise.resolve(new Response(null, { status: 404 }));
  resources.delete(name);
  const type = name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
  return Promise.resolve(new Response(bytes, { headers: { "Content-Type": type } }));
};

export function loadResources(entries: [string, ArrayBuffer][]): void {
  for (const [name, bytes] of entries) resources.set(name, bytes);
}
