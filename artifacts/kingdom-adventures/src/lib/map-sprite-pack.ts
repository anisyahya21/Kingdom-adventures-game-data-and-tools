import { fetchReleaseAsset } from "./release-assets";

declare const __MAP_SPRITE_PACK__: { src: string; sha256: string } | undefined;

type Pack = Map<string, Blob>;
let pending: Promise<Pack | null> | undefined;
const urls = new Map<string,string>();

async function readPack(src: string, expected: string): Promise<Pack | null> {
  const response = await fetchReleaseAsset(src);
  if (!response.ok) return null;
  const bytes = await response.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  if (Array.from(hash,b => b.toString(16).padStart(2,"0")).join("") !== expected) return null;
  const length = new DataView(bytes).getUint32(0,true);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,length))) as [string,number][];
  const pack: Pack = new Map();
  let offset = 4+length;
  for (const [name,n] of index) {
    if (!Number.isSafeInteger(n) || n<=0 || offset+n>bytes.byteLength || pack.has(name)) return null;
    pack.set(name,new Blob([new Uint8Array(bytes,offset,n)],{type:"image/png"}));
    offset += n;
  }
  return offset === bytes.byteLength ? pack : null;
}

// Started with the map's own metadata requests, never on a different page.
// A missing, stale or damaged bundle leaves all individual paths available.
export function startMapSprites() {
  if (typeof __MAP_SPRITE_PACK__ === "undefined" || !globalThis.crypto?.subtle || !URL.createObjectURL) return;
  const {src,sha256} = __MAP_SPRITE_PACK__;
  pending ??= readPack(src,sha256).catch(() => null);
}

export async function packedMapSprite(path: string) {
  const name = path.split("/").slice(-2).join("/");
  const blob = (await pending)?.get(name);
  if (!blob) return null;
  // Some sprite URLs are reused as DOM sources by later map views. Allocate
  // at most one per packed entry for this document, across all mounts.
  if (!urls.has(name)) urls.set(name,URL.createObjectURL(blob));
  return urls.get(name) ?? null;
}
