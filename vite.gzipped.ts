import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";

/** `import url from "file?gzipped"` publishes the file compressed: the host only takes files up to 25 MB. */
export function gzipped(): Plugin {
  const mark = "?gzipped";
  let building = false;
  return {
    name: "gzipped",
    enforce: "pre",
    configResolved(config) { building = config.command === "build"; },
    async resolveId(id, importer) {
      if (!id.endsWith(mark)) return;
      const found = await this.resolve(id.slice(0, -mark.length), importer, { skipSelf: true });
      return found && found.id + mark;
    },
    async load(id) {
      if (!id.endsWith(mark)) return;
      const file = id.slice(0, -mark.length);
      // While developing, the file goes as it is.
      if (!building) return `export default ${JSON.stringify(`/@fs/${file.replace(/^\//, "")}`)}`;
      const ref = this.emitFile({ type: "asset", name: `${basename(file)}.gz`, source: gzipSync(await readFile(file), { level: 9 }) });
      return `export default import.meta.ROLLUP_FILE_URL_${ref}`;
    },
  };
}
