import { createWorkerServer } from "./server.ts";

const port = Number(process.env.WORKER_PORT ?? 8081);
const host = process.env.WORKER_HOST ?? "0.0.0.0";
const server = createWorkerServer();

server.listen(port, host, () => {
  console.log(JSON.stringify({ level: "info", msg: "worker started", port, node: process.version }));
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.log(JSON.stringify({ level: "info", msg: "worker stopping", signal }));
    server.close(() => process.exit(0));
  });
}
