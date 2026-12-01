import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { veniceBalance } from "../../src/venice/client.js";
import { veniceModel } from "../../src/venice/model.js";
const acct = privateKeyToAccount(generatePrivateKey());
const signer = { address: acct.address, signMessage: (m: string) => acct.signMessage({ message: m }), signTypedData: (a: unknown) => acct.signTypedData(a as never) };
try { console.log("balance:", await veniceBalance(signer)); } catch (e) { console.log("balance error:", (e as Error).message); }
try {
  await veniceModel(signer)({ max_tokens: 20, system: [{ type: "text", text: "Say hi." }], messages: [{ role: "user", content: "hi" }] } as never);
  console.log("chat: ok (unexpected for an empty wallet)");
} catch (e) { console.log("chat:", (e as Error).message); }
