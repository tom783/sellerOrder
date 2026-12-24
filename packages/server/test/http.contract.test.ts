import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { commandSchema, commandReceiptSchema, errorStatus, problemSchema, fieldErrorSchema } from "@sellerorder/contracts";
import { ApiError, problemResponse } from "../src/problem.ts";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
describe("API 공통 규범 실제 대조", () => {
  it("오류 code와 HTTP status 전체가 승인 responses 정의와 같다", () => {
    const mapped: Record<string, number> = {};
    for (const [name, value] of Object.entries(api.components.responses) as [string, { description: string }][]) {
      if (!/^Error\d+$/.test(name)) continue;
      for (const code of value.description.split(":")[1]!.split(",").map(code => code.trim())) mapped[code] = Number(name.slice(5));
    }
    expect(errorStatus).toEqual(mapped);
    expect(Object.keys(errorStatus).sort()).toEqual([...api.components.schemas.Problem.properties.code.enum].sort());
  });
  it("회수된 거래 연결은 재시도 불가 409 공용 오류다", async () => {
    const response = problemResponse(new ApiError("TRADE_CONNECTION_REVOKED"), "contract-test");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "TRADE_CONNECTION_REVOKED", status: 409, retryable: false });
    expect(problemSchema.safeParse({ type: "about:blank", title: "회수됨", status: 409, code: "TRADE_CONNECTION_REVOKED", traceId: "contract-test", retryable: true }).success).toBe(false);
  });
  it("R183 부정 조건은 승인 명세와 공용 최소 문제 응답에 대응한다", async () => {
    // 명세와 직렬화 대조만 수행하며 권한·경합을 실행하는 시험이 아니다.
    const negative = api["x-r183-revocation-result"].negativeCases;
    const cases = [
      ["foreignTenant", 404, "NOT_FOUND"], ["unknownConnection", 404, "NOT_FOUND"],
      ["differentConnection", 404, "NOT_FOUND"], ["differentIdempotencyKey", "revoked_409", "TRADE_CONNECTION_REVOKED"],
      ["differentFingerprint", "revoked_409", "TRADE_CONNECTION_REVOKED"], ["differentOriginalActor", "revoked_409", "TRADE_CONNECTION_REVOKED"], ["missingCompletionProof", "revoked_409", "TRADE_CONNECTION_REVOKED"],
      ["effectNotCompleted", "revoked_409", "TRADE_CONNECTION_REVOKED"], ["completedAfterRevocation", "revoked_409", "TRADE_CONNECTION_REVOKED"],
    ] as const;
    for (const [name, decision, code] of cases) {
      expect(negative[name], name).toBe(decision);
      const response = problemResponse(new ApiError(code), "trace");
      const status = decision === 404 ? 404 : 409;
      expect(response.status, name).toBe(status);
      expect(await response.json(), name).toEqual({ type: "about:blank", title: code, status, code, traceId: "trace", retryable: false });
    }
  });
  it("회수 전 완료 오류는 선택 정보를 제거한 재시도 불가 최소 응답이다", async () => {
    const response = problemResponse(new ApiError("TRADE_CONNECTION_REVOKED_AFTER_EFFECT", {
      currentRevision: 42, errors: [{ path: "/receipt", code: "SECRET", message: "receipt-id" }], retryAfterSeconds: 5,
    }), "fresh-trace");
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body).toEqual({ type: "about:blank", title: "TRADE_CONNECTION_REVOKED_AFTER_EFFECT", status: 409,
      code: "TRADE_CONNECTION_REVOKED_AFTER_EFFECT", traceId: "fresh-trace", retryable: false });
    expect([...response.headers.keys()].sort()).toEqual(["cache-control", "content-type", "x-request-id"]);
    expect(JSON.stringify(body)).not.toContain("receipt-id");
    expect(problemSchema.safeParse({ ...body, detail: "receipt-id" }).success).toBe(false);
    expect(problemSchema.safeParse({ ...body, receiptId: "receipt-id" }).success).toBe(false);
    expect(problemSchema.safeParse({ ...body, acceptedAt: "2026-12-21T00:00:00Z" }).success).toBe(false);
    for (const extra of [{ retryable: true }, { currentRevision: 1 }, { retryAfterSeconds: 1 },
      { errors: [{ path: "/", code: "x", message: "x" }] }, { status: 404 }, { title: "다른 오류" }])
      expect(problemSchema.safeParse({ ...body, ...extra }).success).toBe(false);
  });
  it("각 operation 오류의 상태가 공용 런타임 매핑과 같다", () => {
    for (const path of Object.values(api.paths) as Record<string, { "x-error-codes"?: Record<string, string[]> }>[]) {
      for (const operation of Object.values(path)) {
        for (const [status, codes] of Object.entries(operation["x-error-codes"] ?? {})) {
          for (const code of codes) expect(code === "PENDING_ORDER_COUNT_CHANGED" ? 409 : errorStatus[code as keyof typeof errorStatus], code).toBe(Number(status));
        }
      }
    }
  });
  for (const [name, schema] of Object.entries({ Problem: problemSchema, FieldError: fieldErrorSchema, Command: commandSchema, CommandReceipt: commandReceiptSchema })) {
    it(`${name}의 필드·필수값·추가 필드 금지가 OpenAPI와 같다`, () => {
      const json = z.toJSONSchema(schema);
      const approved = api.components.schemas[name];
      expect(Object.keys(json.properties ?? {}).sort()).toEqual(Object.keys(approved.properties).sort());
      expect([...(json.required ?? [])].sort()).toEqual([...approved.required].sort());
      expect(json.additionalProperties).toBe(approved.additionalProperties);
      if (name === "Command") {
        const state = json.properties!.state;
        if (typeof state === "boolean") throw new Error("상태 schema가 없습니다.");
        expect(state!.enum).toEqual(approved.properties.state.enum);
      }
    });
  }
  const problem = {
    type: "about:blank", title: "탈퇴 처리 중", status: 403,
    code: "ACCOUNT_CLOSURE_PENDING", traceId: "contract-test", retryable: false,
  };
  const accountClosure = {
    state: "waiting" as const, acceptedAt: "2026-12-14T00:00:00Z", purgeDueAt: "2027-01-13T00:00:00Z",
  };
  it.each(["waiting", "purgePending"] as const)("확정된 탈퇴 접수 %s를 서버 오류 응답에 투영한다", async state => {
    const response = problemResponse(new ApiError("ACCOUNT_CLOSURE_PENDING", { accountClosure: { ...accountClosure, state } }), "contract-test");
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ ...problem, title: "ACCOUNT_CLOSURE_PENDING", accountClosure: { ...accountClosure, state } });
  });
  it("accountClosure의 내부 필드와 required가 승인된 모양을 유지한다", () => {
    const json = z.toJSONSchema(problemSchema).properties!.accountClosure;
    if (typeof json === "boolean") throw new Error("탈퇴 접수 schema가 없습니다.");
    const approved = api.components.schemas.AccountClosureStatus;
    expect(Object.keys(json!.properties ?? {}).sort()).toEqual(Object.keys(approved.properties).sort());
    expect([...(json!.required ?? [])].sort()).toEqual([...approved.required].sort());
    expect(json!.additionalProperties).toBe(false);
    expect(problemSchema.safeParse({ ...problem, accountClosure }).success).toBe(true);
  });
  it("확정 접수 누락·null·잘못된 모양과 다른 오류의 파기 시계를 거절한다", () => {
    for (const value of [undefined, null, {}, { ...accountClosure, state: "accepted" },
      { ...accountClosure, acceptedAt: "2026-12-14T09:00:00+09:00" },
      { ...accountClosure, purgeDueAt: "미정" }, { ...accountClosure, userId: "임의 입력" }]) {
      expect(problemSchema.safeParse({ ...problem, accountClosure: value }).success).toBe(false);
    }
    for (const code of ["KAKAO_LINK_UNCONFIRMED", "RECONSENT_REQUIRED", "SCOPE_FORBIDDEN"]) {
      expect(problemSchema.safeParse({ ...problem, code, accountClosure }).success).toBe(false);
      expect(problemSchema.safeParse({ ...problem, code }).success).toBe(true);
    }
  });
});


// OpenAPI를 직접 읽는 계약 회귀다. DB CAS·worker 인증/복호화의 실행 시험은 각 소비자 PR에서 한다.
describe("R53 연결 일정·대표 공급처 연락처 계약", () => {
  const schemas = api.components.schemas;
  const schedule = api.paths["/schedule-settings"];
  const supplierOperations = [
    api.paths["/suppliers"].get,
    api.paths["/suppliers"].post,
    api.paths["/suppliers/{supplierId}"].put,
  ];

  for (const name of ["ScheduleSettings", "ScheduleSettingsUpdate"]) {
    const times = z.fromJSONSchema(schemas[name].properties.defaultTimes);
    it(`${name}는 1개·24개를 허용하고 시각순이 아닌 요청/예시 순서를 유지한다`, () => {
      const allHours = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
      expect(times.parse(["00:00"])).toEqual(["00:00"]);
      expect(times.parse(allHours)).toEqual(allHours);
      expect(times.parse(["18:00", "09:00", "23:59"])).toEqual(["18:00", "09:00", "23:59"]);
      for (const example of schemas[name].properties.defaultTimes.examples) {
        expect(times.parse(example)).toEqual(example);
      }
    });
    it.each([
      ["빈 배열", []],
      ["25개", Array.from({ length: 25 }, (_, minute) => `09:${String(minute).padStart(2, "0")}`)],
      ["중복", ["09:00", "09:00"]],
      ["24시", ["24:00"]],
      ["60분", ["09:60"]],
      ["시 앞자리 누락", ["9:00"]],
      ["분 앞자리 누락", ["09:0"]],
      ["초 포함", ["09:00:00"]],
      ["오프셋 포함", ["09:00+09:00"]],
      ["앞 공백", [" 09:00"]],
      ["뒤 공백", ["09:00 "]],
      ["후행 개행", ["09:00\n"]],
      ["문자열 아닌 시각", [900]],
      ["null", null],
    ])(`${name}의 잘못된 값 거절: %s`, (_label, value) => {
      expect(times.safeParse(value).success).toBe(false);
    });
  }

  it("두 연결 DTO와 행별 예상 판은 공통 연결 root이며 공통 일정 root와 구별된다", () => {
    const source = schemas.Connection.properties.revision["x-db-proposed-source"];
    expect(source).toBe("channel_connections.mutation_revision");
    expect(schemas.ConnectionScheduleSettings.properties.revision["x-db-proposed-source"]).toBe(source);
    expect(schemas.ConnectionScheduleUpdate.properties.expectedRevision["x-db-proposed-source"]).toBe(source);
    expect(schemas.ScheduleSettings.properties.revision["x-db-proposed-source"]).toBe("schedule_settings.mutation_revision");
    for (const field of [schemas.Connection.properties.revision, schemas.ConnectionScheduleSettings.properties.revision,
      schemas.ConnectionScheduleUpdate.properties.expectedRevision, schemas.ScheduleSettings.properties.revision]) {
      expect(field.$ref).toBe("#/components/schemas/Revision");
    }
    expect(schemas.ScheduleSettings.properties.connections.items.$ref).toBe("#/components/schemas/ConnectionScheduleSettings");
    expect(schemas.ScheduleSettingsUpdate.properties.connections.items.$ref).toBe("#/components/schemas/ConnectionScheduleUpdate");
    expect(schedule.put.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(schedule.put.requestBody.content["application/json"].schema.$ref).toBe("#/components/schemas/ScheduleSettingsUpdate");
    expect(schedule.put.responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/ScheduleSettingsResult");
    expect(schemas.ScheduleSettingsResult.properties.settings.$ref).toBe(schedule.get.responses["200"].content["application/json"].schema.$ref);
    expect(schedule.put["x-error-codes"]["412"]).toContain("VERSION_CONFLICT");
    expect(schedule.put["x-error-codes"]["422"]).toContain("VALIDATION_FAILED");
    expect(schedule.put["x-error-codes"]["428"]).toContain("PRECONDITION_REQUIRED");
  });

  it("연결·공통 JSON 판과 정규10진 헤더는 안전 정수 양끝을 허용하고 잘못된 형식을 거절한다", () => {
    const revision = z.fromJSONSchema(schemas.Revision);
    const headerSchema = api.components.parameters.ExpectedRevision.schema;
    // Zod는 type 없는 pattern 분기를 변환하지 않으므로 부모가 보장하는 string 타입을 명시한다.
    const header = z.fromJSONSchema({ ...headerSchema,
      allOf: headerSchema.allOf.map((constraint: object) => ({ type: headerSchema.type, ...constraint })),
    });
    for (const value of [0, 1, Number.MAX_SAFE_INTEGER]) {
      expect(revision.safeParse(value).success).toBe(true);
      expect(header.safeParse(String(value)).success).toBe(true);
    }
    for (const value of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, "1", null]) {
      expect(revision.safeParse(value).success).toBe(false);
    }
    for (const value of ["", "01", "+1", "-1", "1.0", "1e0", '"1"', " 1", "1 ", "1\n", "9007199254740992"]) {
      expect(header.safeParse(value).success).toBe(false);
    }
  });

  it("연락처를 담는 응답 참조 그래프는 세 대표 operation에 한정된다", () => {
    // 응답이 감싼 DTO도 따라가서 공개/포털/실행기로의 간접 Supplier 노출을 탐지한다.
    function reachesSupplier(value: unknown, seen = new Set<string>()): boolean {
      if (!value || typeof value !== "object") return false;
      const ref = (value as { $ref?: string }).$ref;
      if (ref === "#/components/schemas/Supplier") return true;
      if (ref && !seen.has(ref)) {
        seen.add(ref);
        const target = ref.slice(2).split("/").reduce((node, key) => node[key], api);
        if (reachesSupplier(target, seen)) return true;
      }
      return Object.values(value).some(child => reachesSupplier(child, seen));
    }
    const exposed = [];
    for (const path of Object.values(api.paths) as Record<string, { operationId: string; responses?: unknown }>[]) {
      for (const operation of Object.values(path)) {
        if (reachesSupplier(operation.responses)) exposed.push(operation.operationId);
      }
    }
    expect(exposed.sort()).toEqual(supplierOperations.map(op => op.operationId).sort());
    expect(api["x-supplier-contact-projection"].operations.slice().sort()).toEqual(exposed);
    expect(Object.keys(api.paths).some(path => path.includes("/internal/") || path.includes("supplier-contacts"))).toBe(false);
    for (const operation of supplierOperations) {
      expect(operation["x-actor"]).toBe("owner");
      expect(operation.security).toEqual(operation["x-state-changing"]
        ? [{ SellerSession: [], SellerCsrf: [] }] : [{ SellerSession: [] }]);
      expect(operation["x-contact-projection"]).toContain("x-supplier-contact-projection");
      for (const status of ["401", "403", "404", "503"]) {
        expect(operation.responses[status].$ref).toBe(`#/components/responses/Error${status}`);
      }
      expect(operation["x-error-codes"]["503"]).toContain("TEMPORARILY_UNAVAILABLE");
      for (const [status, response] of Object.entries(operation.responses) as [string, { headers?: Record<string, { schema: { const: string } }> }][]) {
        if (status.startsWith("2")) expect(response.headers?.["Cache-Control"]?.schema.const).toBe("no-store");
      }
    }
  });

  it("기존 Supplier 연락처의 필수값·null 의미와 비밀 참조 비노출을 유지한다", () => {
    expect(schemas.Supplier.additionalProperties).toBe(false);
    for (const field of ["contactName", "phone", "email"]) expect(schemas.Supplier.required).toContain(field);
    const contactName = z.fromJSONSchema(schemas.Supplier.properties.contactName);
    const phone = z.fromJSONSchema(schemas.Supplier.properties.phone);
    const email = z.fromJSONSchema(schemas.Supplier.properties.email);
    expect(contactName.safeParse("합성 담당자").success).toBe(true);
    expect(phone.safeParse("01000000000").success).toBe(true);
    for (const value of [null, ""]) {
      expect(contactName.safeParse(value).success).toBe(false);
      expect(phone.safeParse(value).success).toBe(false);
    }
    expect(email.safeParse(null).success).toBe(true);
    expect(email.safeParse("fixture@example.invalid").success).toBe(true);
    expect(email.safeParse("").success).toBe(false);
    for (const field of ["key", "ciphertext", "contact_ref", "contactRef", "sellerId", "role"]) {
      expect(schemas.Supplier.properties).not.toHaveProperty(field);
    }
    expect(schemas.SupplierPage.properties.items.items.$ref).toBe("#/components/schemas/Supplier");
  });
});

describe("R52의 구 ETag 설명 네 곳", () => {
  const startWrite = api.paths["/runner/jobs/{jobId}/write-start"].post.requestBody.content["application/json"].schema.properties;
  const accept = api.paths["/ai/proposals/{taskId}/accept"].post.requestBody.content["application/json"].schema.properties;
  it.each([
    ["startJobWrite.targetRevision", startWrite.targetRevision],
    ["startJobWrite.shipmentRevision", startWrite.shipmentRevision.anyOf[0]],
    ["acceptAIProposal.proposalRevision", accept.proposalRevision],
    ["RowResult.revision", api.components.schemas.RowResult.properties.revision.anyOf[0]],
  ])("%s: 기존 검증 보존·HTTP validator와 쓰기 판 구별", (_name, schema) => {
    const { description, ...validation } = schema;
    expect(validation).toEqual({ type: "integer", minimum: 0 });
    expect(description).toContain("X-Expected-Revision");
    expect(description).not.toContain("ETag는 큰따옴표");
  });
});

describe("현재 상태 Problem 직렬화", () => {
  it("한글 현재 상태를 실제 Node HTTP 응답의 JSON으로 전달한다", async () => {
    const { createServer } = await import("node:http");
    const server = createServer(async (_request, response) => {
      const problem = problemResponse(new ApiError("INVALID_TRANSITION", { currentState: "출고중지됨", currentStateDomain: "fulfillment" }), "trace");
      response.writeHead(problem.status, Object.fromEntries(problem.headers.entries()));
      response.end(await problem.text());
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("서버 주소가 없습니다.");
      const response = await fetch(`http://127.0.0.1:${address.port}`);
      expect(response.status).toBe(409);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-current-state")).toBeNull();
      expect(await response.json()).toMatchObject({ code: "INVALID_TRANSITION", currentState: "출고중지됨", currentStateDomain: "fulfillment" });
    } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  });
  it("상태와 영역은 함께 있을 때만 INVALID_TRANSITION에서 허용한다", () => {
    const base = { type: "about:blank", title: "상태", status: 409, code: "INVALID_TRANSITION", traceId: "trace", retryable: false };
    expect(problemSchema.safeParse(base).success).toBe(true);
    expect(problemSchema.safeParse({ ...base, currentState: "출고중지됨", currentStateDomain: "fulfillment" }).success).toBe(true);
    for (const value of [{ ...base, currentState: "출고중지됨" }, { ...base, currentStateDomain: "fulfillment" }, { ...base, code: "TRADE_CONNECTION_REVOKED", currentState: "출고중지됨", currentStateDomain: "fulfillment" }, { ...base, code: "NOT_FOUND", status: 404, currentState: "출고중지됨", currentStateDomain: "fulfillment" }]) expect(problemSchema.safeParse(value).success).toBe(false);
  });
});
