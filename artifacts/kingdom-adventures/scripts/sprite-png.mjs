import { crc32 } from "node:zlib";

const signature = Buffer.from("89504e470d0a1a0a","hex");
const end = Buffer.from("0000000049454e44","hex");
const checksum = Buffer.from("ae426082","hex");

// A group of extracted sprites ends at the literal IEND, omitting only
// its CRC. WebKit may paint such an image just once. Complete that exact
// case without re-encoding the art or accepting any other damaged chunk.
export function completeSprite(bytes, name) {
  if (!bytes.subarray(-8).equals(end) || !bytes.subarray(0,8).equals(signature)) return bytes;
  const result = Buffer.concat([bytes, checksum]);
  validatePng(result, name);
  return result;
}

export function validatePng(bytes, name) {
  if (!bytes.subarray(0,8).equals(signature)) throw Error("Invalid PNG signature " + name);
  let data = false;
  for (let i=8; i+12<=bytes.length;) {
    const n = bytes.readUInt32BE(i);
    const type = bytes.toString("ascii",i+4,i+8);
    if (i+12+n>bytes.length || (i===8 && type!=="IHDR") ||
        crc32(bytes.subarray(i+4,i+8+n)) !== bytes.readUInt32BE(i+8+n)) {
      throw Error("Invalid PNG chunk " + type + " in " + name);
    }
    i += n+12;
    if (type==="IDAT") data = true;
    if (type==="IEND") {
      if (n===0 && data && i===bytes.length) return;
      break;
    }
  }
  throw Error("Incomplete PNG " + name);
}
