import { checkPrice } from "../../src/data/oracle.js";
import { livePrice } from "../../src/data/prices.js";
for (const t of ["NVDA", "TSLA", "SPCX", "ANT", "MU"]) console.log(t, JSON.stringify(await checkPrice(t, livePrice)));
