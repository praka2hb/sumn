import { serve } from "@hono/node-server";

import app from "./app.js";

const port = Number(process.env.PORT ?? 3100);
serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? "127.0.0.1" }, (i) => console.log(`web on http://localhost:${i.port}`));
