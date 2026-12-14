#!/bin/sh
set -eu
umask 077
if [ ! -r /opt/host-openai/codex/bin/codex.js ]; then
  echo 'HOST_CODEX_PACKAGE_MISSING: check WATCH_HOST_OPENAI_DIR' >&2
  exit 1
fi
node --input-type=module -e '
import { readFileSync } from "node:fs";
try {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  for (const name of Object.keys(manifest.dependencies)) {
    const expected = lock.packages[`node_modules/${name}`]?.version;
    const installed = JSON.parse(readFileSync(`node_modules/${name}/package.json`, "utf8"));
    if (!expected || lock.packages[""]?.dependencies?.[name] !== manifest.dependencies[name]
      || installed.version !== expected) throw new Error("mismatch");
  }
} catch {
  console.error("HOST_NODE_PACKAGES_INVALID: check WATCH_HOST_NODE_MODULES_DIR against package-lock.json");
  process.exit(1);
}
'
node --input-type=module -e '
import { accessSync, constants } from "node:fs";
import { chromium } from "playwright";
try { accessSync(chromium.executablePath(), constants.R_OK | constants.X_OK); }
catch { console.error("HOST_BROWSER_PACKAGE_MISSING: check WATCH_HOST_BROWSERS_DIR and the Playwright browser revision"); process.exit(1); }
'
mkdir -p /data/state /data/auth /data/codex /data/agy /data/claude
exec "$@"
