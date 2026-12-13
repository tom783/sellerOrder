import { createServer, type Server } from "node:http";
import { healthBody } from "./health.ts";
import { ApiError, problemResponse } from "@sellerorder/server";

/** Health endpoint only. Scheduler, job runner and runner gateway come later. */
export function createWorkerServer(): Server {
  return createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(healthBody()));
      return;
    }
    const response = problemResponse(new ApiError("NOT_FOUND"));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    void response.text().then(body => res.end(body));
  });
}
