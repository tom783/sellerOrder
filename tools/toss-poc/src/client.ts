import { API_PREFIX, ENVIRONMENTS, NO_PARTNER_NAME, READ_PATHS } from "./endpoints.ts";
import type { EnvironmentName } from "./endpoints.ts";

export type HttpRequest = { method: "GET" | "POST"; url: string; headers: Record<string, string>; body?: string };
export type HttpResponse = { status: number; body: unknown };
export type Transport = (request: HttpRequest) => Promise<HttpResponse>;
export type Clock = { now(): number; sleep(ms: number): Promise<void> };
export type Credentials = { accessKey: string; secretKey: string };

/** 메시지에는 코드와 고정 문구만 넣는다. 응답 본문·키·토큰·주소 값은 넣지 않는다. */
export class PocError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`[${code}] ${message}`);
    this.name = "PocError";
    this.code = code;
  }
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * 쓰기 경로 차단. 허용: 정해진 토큰 주소로의 POST 하나, 읽기 목록 경로로의 GET.
 * 그 밖의 메서드·호스트·경로는 전송 전에 거절한다.
 */
export function assertReadOnly(environment: EnvironmentName, method: string, url: string): void {
  const target = ENVIRONMENTS[environment];
  if (method === "POST" && url === target.token) return;
  if (method !== "GET") throw new PocError("WRITE_BLOCKED", "읽기 PoC는 GET만 보냅니다.");
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new PocError("WRITE_BLOCKED", "주소를 해석할 수 없습니다."); }
  if (parsed.origin !== target.api || !parsed.pathname.startsWith(`${API_PREFIX}/`)) {
    throw new PocError("WRITE_BLOCKED", "허용한 토스 읽기 주소가 아닙니다.");
  }
  const path = parsed.pathname.slice(API_PREFIX.length);
  if (!READ_PATHS.some((pattern) => pattern.test(path))) throw new PocError("WRITE_BLOCKED", "허용 목록에 없는 경로입니다.");
}

/** 직렬 대기열. 두 호출 사이 최소 간격 = 1000/초당 상한(기본 초당 5회 → 200ms). 토큰 호출도 같은 예산을 쓴다. */
export class RateLimiter {
  #interval: number;
  #next = 0;
  #queue: Promise<void> = Promise.resolve();
  readonly #clock: Clock;
  static readonly MAX_INTERVAL_MS = 5_000;

  constructor(perSecond = 5, clock: Clock = systemClock) {
    if (!(perSecond > 0 && perSecond <= 5)) throw new PocError("RATE", "읽기 예산은 초당 5회 이하입니다(TECH_SPEC 4-2).");
    this.#interval = Math.ceil(1000 / perSecond);
    this.#clock = clock;
  }

  get intervalMs(): number { return this.#interval; }

  /** 한도 응답을 받으면 간격을 두 배로 늘린다(상한 5초). */
  backoff(): void { this.#interval = Math.min(this.#interval * 2, RateLimiter.MAX_INTERVAL_MS); }

  wait(): Promise<void> {
    const turn = this.#queue.then(async () => {
      const now = this.#clock.now();
      if (this.#next > now) await this.#clock.sleep(this.#next - now);
      this.#next = Math.max(this.#clock.now(), this.#next) + this.#interval;
    });
    this.#queue = turn.catch(() => undefined);
    return turn;
  }
}

const CODE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** 응답에서 오류 코드만 꺼낸다. 형식이 코드가 아니면 버린다(사유 문장·값은 출력하지 않음). */
export function errorCode(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const record = body as Record<string, unknown>;
  const nested = record.error && typeof record.error === "object" ? record.error as Record<string, unknown> : {};
  // TOSS 1-1: 문서마다 errorCode·ErrorType 이름이 달라 둘 다 본다.
  for (const value of [nested.errorCode, nested.ErrorType, record.errorCode, record.ErrorType]) {
    if (typeof value === "string" && CODE.test(value)) return value;
  }
  return undefined;
}

/** 한도 응답: 문서대로 HTTP 200 + TOO_MANY_REQUEST, 또는 본문 코드가 없더라도 HTTP 429. 둘 다 즉시 멈춘다. */
export function isRateLimited(response: HttpResponse): boolean {
  return response.status === 429 || errorCode(response.body) === "TOO_MANY_REQUEST";
}

export type TokenReport = { fields: string[]; tokenType: string; expiresInDays: number | null; scopeGranted: boolean; status: number };

/** 문서의 scope 값. 인증 API OpenAPI·토큰 발급 가이드 모두 "toss-shopping-fep:write 고정"(2026-12-14 확인). */
export const TOKEN_SCOPE = "toss-shopping-fep:write";

/**
 * 토큰 요청 본문. 문서 curl 과 같은 모양: grant_type·client_id·client_secret·scope, form-urlencoded.
 * 키 값만 인코딩하고 scope 는 문서 그대로 쓴다(콜론을 %3A 로 바꾸지 않음).
 * 표의 clientId·clientSecret 은 2026-12-14 실제 실행에서 HTTP 400 invalid_client 로 거절돼 쓰지 않는다.
 */
export function tokenRequestBody(credentials: Credentials, options: { scope: boolean } = { scope: true }): string {
  const parts = [`grant_type=client_credentials`, `client_id=${encodeURIComponent(credentials.accessKey)}`, `client_secret=${encodeURIComponent(credentials.secretKey)}`];
  if (options.scope) parts.push(`scope=${TOKEN_SCOPE}`);
  return parts.join("&");
}

/** OAuth 오류 코드별 고정 안내(RFC 6749 5.2). 응답 문장은 쓰지 않는다. */
export const TOKEN_HINTS: Record<string, string> = {
  invalid_scope: "키 쌍은 받아들여졌고 scope 만 거절된 것으로 보임 — 이 키가 토스쇼핑 API(Direct API) 키인지, 운영(prod) 키인지 확인",
  invalid_client: "키 쌍이 거절됨 — Access Key·Secret Key 값과 환경(prod/alpha) 확인",
  invalid_request: "요청 형식이 거절됨 — 본문 칸 이름 확인",
  unauthorized_client: "이 키에 client_credentials 발급 권한이 없음 — 키 종류 확인",
  invalid_grant: "grant 가 거절됨 — 키 상태(삭제·재발급) 확인",
};

export type TokenDiagnosis = { attempts: { form: "문서 형식" | "scope 생략"; status: number; code: string; scopeGranted?: boolean; scopeCount?: number }[] };

export type Client = {
  issueToken(): Promise<TokenReport>;
  /** 진단 전용(read 와 따로): 문서 형식 1회, invalid_scope 면 scope 생략 1회. 받은 토큰은 쓰지 않고 버린다. */
  diagnoseToken(): Promise<TokenDiagnosis>;
  get(path: string, query?: Record<string, string | number | undefined>): Promise<unknown>;
  readonly calls: number;
  readonly limiter: RateLimiter;
  /** 출력 직전 가림 검사용(메모리 안에서만 쓴다): 키·토큰과 응답에서 본 문자열. */
  sensitiveValues(): { secrets: Iterable<string>; observed: Iterable<string> };
};

export type ClientOptions = {
  environment: EnvironmentName;
  transport: Transport;
  credentials: Credentials;
  limiter?: RateLimiter;
  maxCalls?: number;
};

const FIELD = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

function collectStrings(value: unknown, into: Set<string>, depth = 0): void {
  if (depth > 32) return;
  if (typeof value === "string") into.add(value);
  else if (typeof value === "number" && Number.isInteger(value) && Math.abs(value) >= 100_000) into.add(String(value));
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, into, depth + 1);
  else if (value && typeof value === "object") for (const item of Object.values(value)) collectStrings(item, into, depth + 1);
}

export function createClient(options: ClientOptions): Client {
  const { environment, transport, credentials } = options;
  const limiter = options.limiter ?? new RateLimiter();
  const maxCalls = options.maxCalls ?? 600;
  const target = ENVIRONMENTS[environment];
  const observed = new Set<string>();
  let token: string | undefined;
  const discarded = new Set<string>();
  let calls = 0;

  async function send(request: HttpRequest): Promise<HttpResponse> {
    assertReadOnly(environment, request.method, request.url);
    if (calls >= maxCalls) throw new PocError("CALL_CAP", `한 번 실행의 호출 상한(${maxCalls}회)에 닿아 멈춥니다.`);
    await limiter.wait();
    calls += 1;
    try {
      return await transport(request);
    } catch (error) {
      if (error instanceof PocError) throw error;
      throw new PocError("NETWORK", "토스 연결 실패(시간 초과·연결 거부·TLS). 등록한 IP에서 실행했는지 확인하세요.");
    }
  }

  async function requestToken(withScope: boolean) {
    const body = tokenRequestBody(credentials, { scope: withScope });
    const response = await send({ method: "POST", url: target.token, headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body });
    const parsed = response.body && typeof response.body === "object" ? response.body as Record<string, unknown> : {};
    const oauthError = typeof parsed.error === "string" && CODE.test(parsed.error) ? parsed.error : undefined;
    const accessToken = response.status === 200 && typeof parsed.access_token === "string" && parsed.access_token ? parsed.access_token : undefined;
    const scopes = typeof parsed.scope === "string" ? parsed.scope.split(/\s+/).filter(Boolean) : [];
    if (isRateLimited(response)) { limiter.backoff(); throw new PocError("TOO_MANY_REQUEST", "토큰 발급에서 한도 응답을 받아 멈춥니다."); }
    return { response, body: parsed, accessToken, scopes, code: errorCode(parsed) ?? oauthError ?? "-" };
  }

  function tokenFailure(status: number, code: string): PocError {
    const hint = TOKEN_HINTS[code];
    return new PocError("TOKEN_FAILED", `토큰 발급 실패(문서 형식 1회: HTTP ${status} ${code})${hint ? ` — ${hint}` : ""}.`);
  }

  return {
    get calls() { return calls; },
    limiter,
    sensitiveValues() {
      return { secrets: [credentials.accessKey, credentials.secretKey, ...(token ? [token] : []), ...discarded], observed };
    },

    async issueToken() {
      // 문서가 정한 형식 하나로 한 번만 보낸다(본문 이름을 바꿔 다시 보내지 않음).
      const { response, body, accessToken, scopes, code } = await requestToken(true);
      if (!accessToken) throw tokenFailure(response.status, code);
      token = accessToken;
      return {
        status: response.status,
        fields: Object.keys(body).filter((key) => FIELD.test(key)).sort(),
        tokenType: typeof body.token_type === "string" && CODE.test(body.token_type) ? body.token_type : "형식 다름",
        expiresInDays: typeof body.expires_in === "number" ? Math.round(body.expires_in / 86_400) : null,
        scopeGranted: scopes.includes(TOKEN_SCOPE),
      };
    },

    async diagnoseToken() {
      const attempts: TokenDiagnosis["attempts"] = [];
      for (const withScope of [true, false]) {
        const { response, accessToken, scopes, code } = await requestToken(withScope);
        // 진단에서 받은 토큰은 조회에 쓰지 않는다. 가림 그물에만 넣고 버린다.
        if (accessToken) discarded.add(accessToken);
        attempts.push({ form: withScope ? "문서 형식" : "scope 생략", status: response.status, code, ...(accessToken ? { scopeGranted: scopes.includes(TOKEN_SCOPE), scopeCount: scopes.length } : {}) });
        if (!withScope || code !== "invalid_scope") break;
      }
      return { attempts };
    },

    async get(path, query = {}) {
      if (!token) throw new PocError("NO_TOKEN", "토큰을 먼저 발급해야 합니다.");
      const url = new URL(`${target.api}${API_PREFIX}${path}`);
      for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
      if (!NO_PARTNER_NAME.some((pattern) => pattern.test(path))) url.searchParams.set("partnerName", "sellerOrder");
      const response = await send({ method: "GET", url: url.toString(), headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
      if (isRateLimited(response)) {
        limiter.backoff();
        throw new PocError("TOO_MANY_REQUEST", "한도 응답(TOO_MANY_REQUEST 또는 HTTP 429)을 받아 실행을 멈추고 간격을 늘립니다.");
      }
      if (response.status === 401) throw new PocError("UNAUTHORIZED", "토큰이 거절됐습니다(HTTP 401).");
      const body = response.body && typeof response.body === "object" ? response.body as Record<string, unknown> : undefined;
      if (response.status !== 200 || !body) throw new PocError("HTTP", `HTTP ${response.status}${errorCode(response.body) ? ` ${errorCode(response.body)}` : ""}`);
      if (body.resultType !== "SUCCESS") throw new PocError("FAIL", `resultType=${typeof body.resultType === "string" && CODE.test(body.resultType) ? body.resultType : "?"} ${errorCode(body) ?? "-"}`);
      collectStrings(body.success, observed);
      return body.success;
    },
  };
}

/** 실제 전송. 리디렉트는 따라가지 않는다(허용 주소 밖으로 나가지 않게). 본문은 메모리에서만 해석한다. */
export const fetchTransport: Transport = async (request) => {
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let body: unknown;
  try { body = JSON.parse(text); } catch { body = null; }
  return { status: response.status, body };
};
