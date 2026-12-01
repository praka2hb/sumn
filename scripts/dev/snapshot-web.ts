import { writeFileSync } from "node:fs";
import app from "../../web/app.js";
const out = process.argv[2];
for (const [path, file] of [["/", "home.html"], ["/a/SOCR", "socr.html"], ["/a/SNIPE", "snipe.html"], ["/launch", "launch.html"]] as const) {
  const res = await app.request(path, { headers: { host: "localhost:3100" } });
  writeFileSync(`${out}/${file}`, (await res.text()).replaceAll('href="/a/', 'href="./').replaceAll('href="/', 'href="./'));
  console.log(path, res.status);
}
