import { once } from "node:events";
import { fileURLToPath } from "node:url";
import next from "next";
import type { createDb } from "@sellerorder/db";
import { OwnerApi } from "@sellerorder/server";
import { SellerAuthApi } from "../../packages/server/src/seller-auth-api.ts";
import { assertLocalTestRuntime } from "../../packages/server/src/local-test-consents.ts";
import { localTestLoginConfigured, type LocalLoginService } from "../../packages/server/src/local-test-login.ts";
import { createLocalWebServer } from "../../packages/server/src/local-web-server.ts";
import type { ConsentManifest } from "../../packages/server/src/consent-manifest.ts";

/** The development entry owns the Node server; no environment flag can assert its bind address. */
export async function startDevelopmentWeb(options: {
  port: number; hostname: string; env: NodeJS.ProcessEnv; db: ReturnType<typeof createDb>; manifest: ConsentManifest; login: LocalLoginService;
}) {
  if (options.env.NODE_ENV !== "development" || options.hostname !== "127.0.0.1" || !Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
    throw new Error("개발 웹은 development와 실제 127.0.0.1 바인딩만 허용합니다.");
  }
  if (localTestLoginConfigured(options.env)) await assertLocalTestRuntime(options.db, options.manifest);
  const app = next({ dev: true, hostname: options.hostname, port: options.port, dir: fileURLToPath(new URL("./", import.meta.url)), turbopack: true });
  const processServices = globalThis as typeof globalThis & { sellerOrderOwnerApi?: OwnerApi; sellerOrderAuthApi?: SellerAuthApi };
  processServices.sellerOrderOwnerApi = new OwnerApi(options.db);
  processServices.sellerOrderAuthApi = new SellerAuthApi(options.db, options.manifest);
  try {
    await app.prepare();
    const handler = app.getRequestHandler();
    const server = createLocalWebServer(handler, options.login, options.env);
    server.on("upgrade", app.getUpgradeHandler());
    server.listen({ host: "127.0.0.1", port: options.port, exclusive: true });
    await once(server, "listening");
    return { server, async close() {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      await app.close();
      delete processServices.sellerOrderOwnerApi; delete processServices.sellerOrderAuthApi;
    } };
  } catch (error) {
    await app.close();
    delete processServices.sellerOrderOwnerApi; delete processServices.sellerOrderAuthApi;
    throw error;
  }
}
