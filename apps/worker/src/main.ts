import { createWorkerServer } from "./server.ts";
import { assertWorkerStartup } from "./local-safety.ts";
import { LocalSafetyError } from "./secrets.ts";

try {
  await assertWorkerStartup();
} catch (error) {
  console.error(error instanceof LocalSafetyError ? error.message : "[LOCAL_REAL_DATA_REFUSED] 사전 점검 오류로 worker 시작을 거부합니다.");
  process.exit(1);
}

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
