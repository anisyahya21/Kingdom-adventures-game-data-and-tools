import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Retire this one-release bridge after the old tabs have aged out.
// Only modules from 5dbc3799 may be restored. An open page has already
// evaluated the old entry point. Never copy it or any HTML or account data.
export const previousEntry = "index-D9rYXmpY.js";
const entryDigest = "7430b10e8e76b86c2124c5762c734f8b8bc7a9b3f8ae9e088247f17c7a0fd564";
const filesDigest = "b5f9fd9e7c1870847a4fed277ef1ba9919c767f32231712bc63d24a728ae568e";
export const previousPackage = "ka-client-5dbc3799.bin";
export const previousVersion = "afc87d78907809b59ba8";
export const previousRules = ["character_sprites","monster-sprites","treasure-icons","website_icons","world-assets"]
  .map(dir => ({source:"/static-v/"+previousVersion+"/"+dir+"/:rest*",destination:"/"+dir+"/:rest*"}));

const digest = value => createHash("sha256").update(value).digest("hex");
const permitted = name => /^[\w.() -]+-[\w-]{8}\.(css|js|txt|png)$/.test(name) &&
  !name.includes("..") && name!==previousEntry;

export async function packPrevious(previousRoot,output) {
  const dir = path.join(previousRoot,"assets");
  if (digest(await readFile(path.join(dir,previousEntry)))!==entryDigest) throw Error("Unexpected previous entry");
  const files = (await readdir(dir)).filter(name=>name!==previousEntry).sort();
  const parts = [];
  for (let i=0; i<files.length; i+=12) {
    const group = await Promise.all(files.slice(i,i+12).map(async name=>{
      if (!permitted(name)) throw Error("Unexpected previous filename");
      const data = await readFile(path.join(dir,name));
      if (name.endsWith(".js") && /syncedDevices|syncGroupId|loadoutBoxSetupShares/.test(data.toString())) {
        throw Error("Unexpected shared data in previous module");
      }
      return [Buffer.from(name+"\0"+data.length+"\0"),data];
    }));
    parts.push(...group.flat());
  }
  const bytes = Buffer.concat(parts);
  if (digest(bytes)!==filesDigest) throw Error("Previous client does not match the reviewed release");
  const payload = gzipSync(bytes,{level:6});
  await writeFile(path.join(output,previousPackage),payload);
  return {files:files.length,packageBytes:payload.length,filename:previousPackage};
}

export function previousFiles(payload) {
  const bytes = gunzipSync(payload,{maxOutputLength:16*1024*1024});
  if (digest(bytes)!==filesDigest) throw Error("Unverified previous client");
  const files = new Map();
  let i=0;
  while (i<bytes.length) {
    const endName = bytes.indexOf(0,i);
    const endLength = bytes.indexOf(0,endName+1);
    const name = bytes.toString("utf8",i,endName);
    const length = Number(bytes.toString("ascii",endName+1,endLength));
    i=endLength+1;
    if (!permitted(name) || files.has(name) || !Number.isSafeInteger(length) || length<=0 || i+length>bytes.length) {
      throw Error("Invalid previous file");
    }
    files.set(name,bytes.subarray(i,i+length));
    i+=length;
  }
  return files;
}

// The Pages build input is never executed. Only the exact reviewed set
// may become first-party static files. Leave current files untouched.
export async function fetchPrevious(origin) {
  const res = await fetch(origin+"/"+previousPackage,{redirect:"error",credentials:"omit",signal:AbortSignal.timeout(30000)});
  if (res.status!==200 || Number(res.headers.get("content-length"))>16*1024*1024) throw Error("Missing previous client");
  return previousFiles(Buffer.from(await res.arrayBuffer()));
}

export async function stagePrevious(files,output) {
  const dir = path.join(output,"assets");
  await mkdir(dir,{recursive:true});
  const found = new Set(await readdir(dir));
  const pending = [];
  for (const [name,data] of files) {
    if (!permitted(name)) throw Error("Unexpected previous asset name");
    if (found.has(name)) {
      if (!(await readFile(path.join(dir,name))).equals(data)) throw Error("Asset collision for "+name);
    } else pending.push([name,data]);
  }
  for (let i=0;i<pending.length;i+=12) {
    await Promise.all(pending.slice(i,i+12).map(([name,data])=>writeFile(path.join(dir,name),data,{flag:"wx"})));
  }
  return {available:files.size,added:pending.length,reused:files.size-pending.length};
}
