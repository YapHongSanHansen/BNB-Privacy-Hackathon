import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";

const { outputFiles } = await build({
  entryPoints: ["main.ts"],
  bundle: true,
  target: "es2022",
  platform: "browser",
  write: false,
  legalComments: "inline",
});
const html = await readFile("index.html", "utf8");
const css = await readFile("styles.css", "utf8");
const script = outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
await writeFile("../../../liquidity-lab.html", html
  .replace("/* STYLES */", () => css)
  .replace("/* SCRIPT */", () => script));
