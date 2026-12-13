import { createServer, type Server } from "node:http";
import { healthBody } from "./health.ts";

/** Health endpoint only. Scheduler, job runner and runner gateway come later. */
export function createWorkerServer(): Server {
  return createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(healthBody()));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });
}
