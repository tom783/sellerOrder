import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createDb } from "@sellerorder/db";
import { sql } from "kysely";
import pgDriver from "pg";
import { fixture } from "./pg-fixture.ts";
import { ConsentManifest } from "../src/consent-manifest.ts";
import { assertLocalTestRuntime, localTestConsentManifest, prepareLocalTestConsents } from "../src/local-test-consents.ts";

describe("명시 합성 동의판 PG17 준비", () => {
  it("같은 판 준비는 멱등하고 제한 LOGIN으로 fence를 소비하며 비시험 판이 있으면 전체를 보존한다", async () => {
    const pg = await fixture();
    const databaseName = "sellerorder_verify_local";
    let created = false, deploy: ReturnType<typeof createDb> | undefined, runtime: ReturnType<typeof createDb> | undefined;
    let preparation: pgDriver.Client | undefined;
    try {
      // Existing databases are never reused or removed; collision fails before ownership is acquired.
      await pg.setup.query(`CREATE DATABASE ${databaseName}`); created = true;
      const deploymentUrl = new URL(process.env.DATABASE_URL!); deploymentUrl.pathname = `/${databaseName}`;
      const env = { ...process.env, DATABASE_URL: deploymentUrl.toString(), DB_VERIFY_ISOLATED: "1" };
      execFileSync(process.execPath, [fileURLToPath(new URL("../../db/scripts/prepare-isolated.ts", import.meta.url))], { env });
      execFileSync(fileURLToPath(new URL("../../db/node_modules/.bin/dbmate", import.meta.url)), ["--migrations-dir", fileURLToPath(new URL("../../db/migrations", import.meta.url)), "--no-dump-schema", "--migration-lock", "migrate", "--strict"], { env });
      deploy = createDb(deploymentUrl.toString());
      preparation = new pgDriver.Client({ connectionString: deploymentUrl.toString() }); await preparation.connect();
      const manifest = localTestConsentManifest();
      await prepareLocalTestConsents(preparation, manifest);
      await prepareLocalTestConsents(preparation, manifest);
      const runtimeUrl = new URL(pg.appUrl); runtimeUrl.pathname = `/${databaseName}`;
      runtime = createDb(runtimeUrl.toString());
      await assertLocalTestRuntime(runtime, manifest);
      await expect(assertLocalTestRuntime(deploy, manifest)).rejects.toThrow("제한 LOGIN");
      const snapshots = () => sql<{ id: string; manifest_digest: string }>`select id,manifest_digest from auth_consent_snapshots order by registered_at`.execute(deploy!);
      expect((await snapshots()).rows).toHaveLength(1);
      const foreign = new ConsentManifest("non-test-synthetic", { ...manifest.documents,
        terms: { ...manifest.documents.terms, version: "non-test-synthetic:terms", content: "별도 합성 보호 대상 문서" } });
      await deploy.transaction().execute(async tx => {
        await sql`set local role sellerorder_owner`.execute(tx);
        await sql`select so_activate_consent_snapshot(${foreign.revision},${foreign.digest},${foreign.documents.terms.version},
          ${foreign.documents.privacyPolicy.version},${foreign.documents.productUpdates.version},${foreign.digests.terms},${foreign.digests.privacyPolicy},${foreign.digests.productUpdates})`.execute(tx);
      });
      const before = (await snapshots()).rows;
      await deploy.transaction().execute(async tx => {
        await sql`set local role sellerorder_owner`.execute(tx);
        await sql`select so_unregister_local_identity_database(current_database()::name)`.execute(tx);
      });
      await expect(prepareLocalTestConsents(preparation, manifest)).rejects.toThrow("시험용 namespace 밖");
      expect((await sql<{ count: number }>`select count(*)::int count from auth_local_test_gate`.execute(deploy)).rows[0]!.count).toBe(0);
      expect((await snapshots()).rows).toEqual(before);
      const active = (await sql<{ manifest_digest: string }>`select s.manifest_digest from auth_consent_head h join auth_consent_snapshots s on s.id=h.current_snapshot_id`.execute(deploy)).rows[0];
      expect(active?.manifest_digest).toBe(foreign.digest);
    } finally {
      await Promise.all([runtime?.destroy(), deploy?.destroy()]);
      await preparation?.end();
      if (created) await pg.setup.query(`DROP DATABASE ${databaseName}`);
      await pg.close();
    }
  });
});
