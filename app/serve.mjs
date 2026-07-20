import app from "./dist/server/server.js"
import { serve } from "srvx/node"
import { serveStatic } from "srvx/static"

serve({
  fetch: app.fetch,
  middleware: [serveStatic({ dir: "./dist/client" })],
  maxRequestBodySize: 250 * 1024 * 1024,
  port: process.env.PORT || 4317,
  hostname: process.env.HOST || "0.0.0.0",
})
