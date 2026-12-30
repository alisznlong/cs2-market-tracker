import { readFile, rename, writeFile } from "node:fs/promises";
import { parseProDirectory } from "../src/pro-index.js";

const path = "PROJECT_DOCUMENTATION/PRO.md";
const response = await fetch("https://raw.githubusercontent.com/alisznlong/cs2-market-tracker/main/" + path,
  { signal: AbortSignal.timeout(20000) });
if (!response.ok) throw Error("Cannot fetch PRO.md: " + response.status);
const markdown = await response.text();
const players = parseProDirectory(markdown);
const local = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
  if (error.code !== "ENOENT") throw error;
  return "";
});
if (local.replaceAll("\r\n","\n") !== markdown.replaceAll("\r\n","\n")) {
  if (local && !process.argv.includes("--replace")) throw Error("Local PRO.md differs. Review before using --replace.");
  await writeFile(path + ".tmp", markdown);
  await rename(path + ".tmp", path);
}
console.log("PRO.md synced:", players.size);
