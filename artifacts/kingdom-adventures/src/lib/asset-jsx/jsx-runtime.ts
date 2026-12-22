import { jsx as reactJsx, jsxs as reactJsxs } from "react/jsx-runtime";
import { releaseAsset } from "../release-assets";

export { Fragment } from "react/jsx-runtime";

// Keep catalog values and editable form state origin-independent. Only DOM
// image sources are mapped. All other elements go to React unchanged.
function withReleaseImages(render: typeof reactJsx): typeof reactJsx {
  return (type, props, key) => {
    if (type === "img" || type === "image") {
      const field = type === "img" ? "src" : "href";
      const value = (props as Record<string, unknown>)[field];
      if (typeof value === "string") {
        const url = releaseAsset(value);
        if (url !== value) return render(type, { ...props as object, crossOrigin: "anonymous", [field]: url }, key);
      }
    }
    return render(type, props, key);
  };
}

export const jsx = withReleaseImages(reactJsx);
export const jsxs = withReleaseImages(reactJsxs);
