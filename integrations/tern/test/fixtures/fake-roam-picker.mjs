import { readFile, writeFile } from "node:fs/promises";

const [command, kind, value, uid] = process.argv.slice(2);
const record = process.env.ROAM_PICKER_RECORD;
const fixtureDir = process.env.ROAM_PICKER_FIXTURES;

if (!record || !fixtureDir) {
  process.stderr.write("fixture environment is incomplete\n");
  process.exit(2);
}

await writeFile(
  record,
  JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }),
  "utf8",
);

if (command !== "search" && command !== "resolve") {
  process.stderr.write("unsupported fixture command\n");
  process.exit(2);
}

const suffix = command === "search" ? "search" : "resolve";
const file = `${suffix}-${kind}.json`;
if (command === "resolve" && (!value || !uid)) {
  process.stderr.write("resolve fixture needs graph and uid\n");
  process.exit(2);
}
process.stdout.write(await readFile(`${fixtureDir}/${file}`, "utf8"));
