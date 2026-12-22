import { createHash } from 'node:crypto';
import { readdir, readFile, cp, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// These public assets are shipped with the app, not fetched user/account data.
export const STATIC_DIRECTORIES = ['world-assets', 'website_icons', 'monster-sprites', 'treasure-icons', 'character_sprites', 'collection-icons', 'zoo-icons'];

// Keep artwork changes independent of the much larger map/sprite cache.
const artworkDirectories = ['brand', 'homepage-artwork', 'icons', 'gacha/job-portraits'];
const thumbnail = 'Images/world-map-v2-thumbnail.jpg';

export async function assetVersion(publicDir, directories = STATIC_DIRECTORIES) {
  const hash = createHash('sha256');
  async function visit(relative) {
    const entries = await readdir(path.join(publicDir, relative), { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const filename = `${relative}/${entry.name}`;
      if (entry.isDirectory()) await visit(filename);
      else if (entry.isFile()) {
        hash.update(filename); hash.update('\0');
        hash.update(await readFile(path.join(publicDir, filename))); hash.update('\0');
      }
    }
  }
  for (const directory of directories) await visit(directory);
  return hash.digest('hex').slice(0, 20);
}

export function versionStaticAssets({ artwork = false } = {}) {
  let config, version, artVersion;
  function versionArtwork(code) {
    if (!artVersion) return code;
    // Rewrite root-relative literals only. Never change remote or nested URLs.
    const paths = [...artworkDirectories.map(dir => dir + '/'), thumbnail];
    for (const prefix of paths) {
      for (const quote of ['"', "'", '`']) {
        code = code.replaceAll(quote + '/' + prefix, quote + '/static-v/' + artVersion + '/' + prefix);
      }
    }
    return code;
  }
  return {
    name: 'version-static-assets', apply: 'build',
    configResolved(value) { config = value; },
    async buildStart() {
      version = await assetVersion(config.publicDir);
      if (artwork) {
        const digest = await assetVersion(config.publicDir, artworkDirectories);
        artVersion = createHash('sha256').update(digest)
          .update(await readFile(path.join(config.publicDir, thumbnail))).digest('hex').slice(0, 20);
      }
    },
    transformIndexHtml(html) { return versionArtwork(html); },
    renderChunk(code) {
      // Runs before Rollup computes chunk hashes. Covers both absolute URLs and
      // BASE_URL-relative strings, including paths imported from JSON catalogs.
      let result = versionArtwork(code);
      for (const directory of STATIC_DIRECTORIES) {
        result = result.replaceAll(`${directory}/`, `static-v/${version}/${directory}/`);
      }
      return result === code ? null : { code: result, map: null };
    },
    async closeBundle() {
      const output = path.resolve(config.root, config.build.outDir, 'static-v', version);
      await mkdir(output, { recursive: true });
      await Promise.all(STATIC_DIRECTORIES.map(directory => cp(
        path.join(config.publicDir, directory), path.join(output, directory), { recursive: true },
      )));
      if (artVersion) {
        // The generated library is an independent document with its own API
        // request. Keep the iframe here and version only its local images.
        const library = await readFile(path.join(output, 'website_icons/preview.html'), 'utf8');
        const preview = library.replace(/<img\b([^>]*?)\bsrc="([\w/() -]+\.png)"/gi,
          (_, attrs, src) => `<img${attrs}loading="lazy" decoding="async" src="/static-v/${version}/website_icons/${src}"`);
        if (preview === library) throw Error('Expected local icons in the generated gallery');
        if (/<img\b[^>]*\bsrc="(?!\/static-v\/)[^"]+"/i.test(preview)) throw Error('Unversioned gallery image');
        await writeFile(path.resolve(config.root, config.build.outDir, 'icon-library-preview.html'), preview);
        const artOutput = path.resolve(config.root, config.build.outDir, 'static-v', artVersion);
        await Promise.all([...artworkDirectories, thumbnail].map(entry => cp(
          path.join(config.publicDir, entry), path.join(artOutput, entry), { recursive: true },
        )));
      }
    },
  };
}
