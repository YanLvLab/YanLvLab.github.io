import * as esbuild from "esbuild";
import { readFile } from "node:fs/promises";
import path from "node:path";

const cssInline = {
  name: "css-inline",
  setup(build) {
    build.onResolve({ filter: /\.css\?inline$/ }, (args) => ({
      path: path.resolve(args.resolveDir, args.path.replace(/\?inline$/, "")),
      namespace: "css-inline",
    }));
    build.onLoad({ filter: /\.css$/, namespace: "css-inline" }, async (args) => {
      const css = await readFile(args.path, "utf8");
      return { contents: `export default ${JSON.stringify(css)};`, loader: "js" };
    });
  },
};

await esbuild.build({
  absWorkingDir: path.dirname(new URL(import.meta.url).pathname),
  entryPoints: ["main.jsx"],
  outfile: "../assets/chrome.js",
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  jsx: "automatic",
  minify: true,
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [cssInline],
  logLevel: "info",
});
