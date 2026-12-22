// Only the checked release HTML has this marker. Never derive the mirror from
// query parameters, browser storage, user-supplied image URLs or API settings.
const marker = typeof document === "undefined"
  ? null
  : document.querySelector<HTMLMetaElement>('meta[name="ka-asset-origin"]');
const mirror = marker?.content ?? "";
const mediaTimeout = 10_000;

function useLocalMedia() {
  if (marker) marker.dataset.localMedia = "1";
}

export function releaseAsset(src: string): string {
  if (!mirror || marker?.dataset.localMedia) return src;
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
    const clear = () => {
      clearTimeout(timer);
      image.removeEventListener("load", clear);
      image.removeEventListener("error", retry, true);
    };
    const retry = (event?: Event) => {
      clear();
      if (image.src !== url || (image.complete && image.naturalWidth)) return;
      event?.stopImmediatePropagation();
      if (!event) useLocalMedia();
      image.src = src;
    };
    const timer = setTimeout(retry, mediaTimeout);
    image.addEventListener("load", clear, { once: true });
    image.addEventListener("error", retry, { once: true, capture: true });
  }
  image.src = url;
}

export async function fetchReleaseAsset(src: string): Promise<Response> {
  const url = releaseAsset(src);
  if (url !== src) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), mediaTimeout);
    try {
      const response = await fetch(url, { credentials: "omit", signal: controller.signal });
      if (response.status === 200 && !response.headers.get("content-type")?.includes("text/html")) {
        // Keep the timeout active through the last byte. A server may send
        // valid headers and then stall halfway through a map or data file.
        // A Blob-backed Response can initiate a second, document-scoped
        // blob: request in WebKit. It can fail as the player changes pages.
        return new Response(await response.arrayBuffer(), { headers: response.headers });
      }
    } catch {
      if (controller.signal.aborted) useLocalMedia();
    } finally { clearTimeout(timer); }
  }
  return fetch(src);
}
