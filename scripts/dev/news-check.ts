import { newsFor } from "../../src/data/news.js";
const items = await newsFor(["NVDA", "SPCX"], { limit: 8 });
console.log(`${items.length} items`);
for (const i of items.slice(0, 8)) console.log(`- [${i.id}] ${i.source} ${new Date(i.publishedAt).toISOString().slice(0,16)} ${i.title.slice(0, 90)}`);
