// Run "node scripts/release.mjs 2.1.1" before publishing the next static release.
// Use "--check" to check that the installed pages and the release marker agree.
import {readFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const dir = new URL("../",import.meta.url);
const file = name => new URL(name,dir);
const marker = file("dhaftar-version.json");
const check = process.argv[2] === "--check";
const version = check ? JSON.parse(readFileSync(marker)).version : process.argv[2];
assert.match(version,/^\d{1,6}\.\d{1,6}\.\d{1,6}$/);
for (const name of ["index","admin","amanah","spending","stock","today","statements"]) {
  const page = file(name + ".html");
  const source = readFileSync(page,"utf8");
  const output = source.replace(/(src|href)="([\w-]+\.(?:js|css))(?:\?v=[\d.]+)?"/g,
    (_,attr,path) => attr + '="' + path + '?v=' + version + '"');
  assert.ok(output.includes('src="dhaftar-status.js?v=' + version + '"'),name);
  if (check) assert.ok(output === source,"Mismatched app version on " + name);
  else writeFileSync(page,output);
}
if (!check) writeFileSync(marker,JSON.stringify({version}) + "\n");
