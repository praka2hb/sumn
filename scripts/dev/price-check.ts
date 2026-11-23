import { livePrice } from "../../src/data/prices.js";
import { stockBySymbol, USDC } from "../../src/config/addresses.js";
import { quote } from "../../src/trade/kyber.js";
for (const t of process.argv.slice(2)) {
  const s = stockBySymbol(t);
  try {
    const q = await quote(USDC, s.address, 100_000_000n, "0x0000000000000000000000000000000000000001");
    console.log(t, "ok", q.amountOutUsd, q.venues, "livePrice:", (await livePrice(t))?.usd);
  } catch (e) {
    console.log(t, "ERR", (e as Error).message);
  }
}
