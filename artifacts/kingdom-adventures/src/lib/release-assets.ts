// Only the checked release HTML has this marker. Never derive the mirror from
// query parameters, browser storage, user-supplied image URLs or API settings.
const mirror = typeof document === "undefined"
  ? ""
  : document.querySelector<HTMLMetaElement>('meta[name="ka-asset-origin"]')?.content ?? "";

export function releaseAsset(src: string): string {
  if (!mirror) return src;
  const path = src.startsWith(location.origin + "/") ? src.slice(location.origin.length) : src;
  if (!path.startsWith("/static-v/") && !/^\/assets\/[\w-]+\.txt$/.test(path)) return src;
  const url = new URL(path, mirror);
  if (url.origin !== mirror || !/^\/(static-v|assets)\//.test(url.pathname)) return src;
  return url.href;
}

/** Canvas images are detached from the document, so handle their errors here. */
export function setReleaseImage(image: HTMLImageElement, src: string) {
  const url = releaseAsset(src);
  if (url !== src) {
    image.crossOrigin = "anonymous";
    image.addEventListener("error", (event) => {
      event.stopImmediatePropagation();
      image.src = src;
    }, { once: true, capture: true });
  }
  image.src = url;
}

export async function fetchReleaseAsset(src: string): Promise<Response> {
  const url = releaseAsset(src);
  if (url !== src) {
    try {
      const response = await fetch(url, { credentials: "omit" });
      if (response.ok && !response.headers.get("content-type")?.includes("text/html")) return response;
    } catch { /* Retry once using the identical first-party copy. */ }
  }
  return fetch(src);
}
