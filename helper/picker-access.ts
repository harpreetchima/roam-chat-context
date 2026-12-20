import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function pickerAccess(dir: string, project: string) {
  // Bind grants to the canonical path AND the saved graph ID. Re-adding a
  // graph under the same name must never restore a removed grant.
  function file(name: string) {
    const hash = createHash("sha256")
      .update(JSON.stringify([project, name]))
      .digest("hex");
    return join(dir, `picker-${hash}.json`);
  }
  function grant(entry: { id: string; name: string }) {
    try {
      const record = JSON.parse(readFileSync(file(entry.name), "utf8"));
      if (record.id === entry.id && record.project === project && typeof record.nonce === "string")
        return record.nonce;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return null;
  }
  return { file, grant };
}
