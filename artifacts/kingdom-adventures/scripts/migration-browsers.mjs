import { chromium, firefox, webkit } from "playwright-core";

// Optional engine runs use separate reports so a subset cannot overwrite
// the normal Chrome and Firefox evidence.
const supported = { chromium, firefox, webkit };
const names = process.env.KA_TEST_ENGINES?.split(",") ?? ["chromium","firefox"];
if (!names.length || !names.every(name => Object.hasOwn(supported,name)) ||
    new Set(names).size !== names.length) throw Error("Invalid KA_TEST_ENGINES");
export const engines = Object.fromEntries(names.map(name=>[name,supported[name]]));
export const reportPrefix = process.env.KA_TEST_ENGINES ? names.join("-")+"-" : "";
export const phoneContext = browser => ({
  viewport: { width:390, height:844 },
  ...(browser.browserType().name()==="webkit" ? {isMobile:true,hasTouch:true,deviceScaleFactor:2} : {}),
});
