import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { OwnerApi } from "../src/owner-api.ts";
import { OwnerSessions } from "../src/auth.ts";
import { routeWebApi } from "../src/routing.ts";

let pg: Awaited<ReturnType<typeof fixture>>, server: Server, base: string;
beforeAll(async () => {
  pg = await fixture();
  const api = new OwnerApi(pg.db, new OwnerSessions(pg.manifestDigest));
  server = createServer((incoming, outgoing) => { void (async () => {
    const request = new Request(`${base}${incoming.url}`, { method: incoming.method, headers: incoming.headers as Record<string, string> });
    const response = await routeWebApi(request, () => api);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(await response.text());
  })(); });
  server.listen(0, "127.0.0.1"); await once(server, "listening"); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); await pg?.close(); });

it("실제 HTTP의 차수 전달 경로는 1단계 값과 미확인을 구별하고 판매자 권한을 지킨다", async () => {
  const owner = await pg.owner("합성 발주 판매자"), other = await pg.owner("다른 합성 판매자");
  const data = await seedReadProvider(pg, owner), { batch } = await seedTodayDispatch(pg, owner, data);
  const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  (createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
  ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/batch-channel", $schema: "https://json-schema.org/draft/2020-12/schema" });
  const validate = ajv.compile({ $ref: "https://sellerorder.invalid/batch-channel#/components/schemas/Batch" });
  for (const [stored, expected] of [["manual", "manual"], ["trade_link", "trade_link"], ["self", "self"], ["unknown_legacy", "unknown"]] as const) {
    await pg.setup.query("UPDATE purchase_orders SET channel_snapshot=$1 WHERE id=$2", [stored, batch]);
    const response = await fetch(`${base}/v1/dashboard`, { headers: { cookie: `so_session=${owner.token}` } });
    expect(response.status).toBe(200);
    const body = await response.json();
    const item = body.openBatches.find((value: { id: string }) => value.id === batch);
    expect(item?.channel).toBe(expected);
    expect(validate(item), JSON.stringify(validate.errors)).toBe(true);
  }
  const response = await fetch(`${base}/v1/dashboard`, { headers: { cookie: `so_session=${other.token}` } });
  expect(response.status).toBe(200);
  expect((await response.json()).openBatches).toEqual([]);
});
