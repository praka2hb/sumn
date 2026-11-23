import { USDC, stockBySymbol, KYBER_ROUTER } from "../../src/config/addresses.js";
import { quote, build } from "../../src/trade/kyber.js";
const w = "0x5fA59300b772D54451e6921c4a0db8FD3dDAD8cE" as const;
for (const t of ["NVDA", "SPCX", "ANT", "TSLA"]) {
  const s = stockBySymbol(t);
  const q = await quote(USDC, s.address, 25_000_000n, w);
  const b = await build(q, w, 100);
  const back = await quote(s.address, USDC, q.amountOut, w);
  console.log(t, `$25 -> ${q.amountOutUsd.toFixed(3)}$ loss ${q.lossBps}bps via ${q.venues.join("/")}; build ok router=${b.router === KYBER_ROUTER} recipientInData=${b.data.toLowerCase().includes(w.slice(2).toLowerCase())} minOut=${b.minOut}; sell back loss ${back.lossBps}bps`);
}
