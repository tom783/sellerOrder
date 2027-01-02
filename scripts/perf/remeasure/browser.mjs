import { createServer, request as forward, Agent } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

const productFirst = ".product-results:not(.task-results) a";
const mainRow = label => '[aria-label="' + label + '"] li';
export const screens = [
  ["홈", "/", ".task-row"],
  ["홈 긴급 칸", "/?homeFilter=urgent", ".task-row"],
  ["홈 남은 할 일 칸", "/?homeFilter=remaining_todos", ".task-row"],
  ["홈 오늘 보낼 발주 칸", "/?homeFilter=today_dispatch", ".dispatch-row"],
  ["상품 목록", "/products", productFirst],
  ["상품 연결", "/products/mapping", productFirst, mainRow("연결 필요 결과")],
  ["상품 상세", "/products/@product", productFirst, ".product-heading"],
  ["상품 판매 금액", "/products/@product/sales", productFirst, ".revenue-detail"],
  ["상품 상세의 발주 설정 탭", "/products/@product/fulfillment", productFirst, ".product-heading", true],
  ["주문함", "/sales/orders", '[aria-label="주문 결과"] tbody tr'],
  ["발주 차수", "/sales/batches", mainRow("발주 결과")],
  ["예외함", "/sales/exceptions", mainRow("예외 결과")],
  ["상품별 주문", "/sales/orders?productId=@product", '[aria-label="주문 결과"] tbody tr'],
  ["상품별 발주", "/sales/batches?productId=@product", mainRow("발주 결과")],
  ["상품별 예외", "/sales/exceptions?productId=@product", mainRow("예외 결과")],
];
export const placeholders = [
  ["상품별 발주 설정", "/products/fulfillment"], ["공급처", "/products/suppliers"], ["발주서 양식", "/products/templates"],
  ["클레임", "/sales/claims"], ["주문 입력", "/sales/intake"],
  ["판매처 연결", "/settings/connections"], ["수집 일정", "/settings/collection"],
  ["연결된 기기", "/settings/devices"], ["AI 연결", "/settings/ai"],
];

export async function addRoundTrip(base, rtt) {
  const agent = new Agent({ keepAlive: true });
  const server = createServer((incoming, response) => {
    const upstream = new URL(incoming.url, base);
    setTimeout(() => {
      if (response.destroyed) return;
      const outgoing = forward(upstream, { method: incoming.method, headers: { ...incoming.headers, host: upstream.host }, agent }, result => {
        result.pause();
        setTimeout(() => {
          if (response.destroyed) { result.destroy(); return; }
          response.writeHead(result.statusCode, result.headers);
          result.pipe(response);
        }, rtt / 2);
      });
      outgoing.on("error", () => { if (!response.headersSent) response.writeHead(502); response.end(); });
      response.on("close", () => { if (!response.writableFinished) outgoing.destroy(); });
      incoming.pipe(outgoing);
    }, rtt / 2);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { base: "http://127.0.0.1:" + server.address().port, close: async () => {
    agent.destroy();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  } };
}

export function requestPath(address) {
  const url = new URL(address);
  const flags = ["view", "scope", "homeFilter", "expandDispatch"].flatMap(key => {
    const value = url.searchParams.get(key);
    return value && /^[a-z_]+$/.test(value) ? [key + "=" + value] : [];
  });
  const path = url.pathname.replace(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/gi, ":id");
  return path + (flags.length ? "?" + flags.join("&") : "");
}

export async function prepareScreen(browser, base, owner, selectedProduct, screen, nextId, observation = null) {
  const [screenName, path, row, bodyRow, incomplete] = screen;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "so_session", value: owner.token, url: base }]);
  const page = await context.newPage(), requests = new Map(), ids = new Map();
  const pageErrors = [];
  const chunks = new Map();
  let lastActivity = 0, navigationStarted = 0;
  const milestones = {};
  const elapsed = () => Date.now() - navigationStarted;
  if (observation) {
    milestones.chunks = [];
    page.on("domcontentloaded", () => { milestones.domReadyMs = elapsed(); });
    page.on("load", () => { milestones.loadMs = elapsed(); });
    page.on("request", req => {
      const pathname = new URL(req.url()).pathname;
      if (!pathname.startsWith("/_next/static/") || !pathname.endsWith(".js")) return;
      const record = { name: pathname, requestMs: elapsed() };
      chunks.set(req, record);
      milestones.chunks.push(record);
    });
    page.on("response", res => {
      const entry = chunks.get(res.request());
      if (entry) Object.assign(entry, { responseMs: elapsed(), status: res.status() });
    });
    page.on("requestfinished", req => {
      const entry = chunks.get(req);
      if (entry) entry.finishMs = elapsed();
    });
    page.on("requestfailed", req => {
      const entry = chunks.get(req);
      if (entry) Object.assign(entry, { finishMs: elapsed(), failure: req.failure()?.errorText });
    });
  }
  // Each real fetch gets a correlation id. Static assets retain Chromium's normal cache behavior.
  await page.route("**/v1/**", async route => {
    const req = route.request(), id = nextId();
    ids.set(req, id);
    return route.continue({ headers: { ...await req.allHeaders(), "x-perf-sample": id } });
  });
  const isApi = req => new URL(req.url()).pathname.startsWith("/v1/");
  page.on("request", req => {
    if (isApi(req)) {
      lastActivity = Date.now();
      if (observation) milestones.firstApiMs ??= elapsed();
      requests.set(req, { path: requestPath(req.url()), method: req.method() });
    }
  });
  page.on("response", response => {
    const entry = requests.get(response.request());
    if (entry) {
      entry.status = response.status();
      entry.trace = response.headers()["x-request-id"];
    }
  });
  const finish = (req, failed) => {
    const entry = requests.get(req);
    if (!entry) return;
    lastActivity = Date.now();
    const timing = req.timing();
    entry.id = ids.get(req);
    entry.epochStart = timing.startTime;
    entry.ms = failed || timing.responseEnd < 0 ? null : timing.responseEnd;
    entry.ended = true;
    if (failed) entry.failure = req.failure()?.errorText ?? "aborted";
  };
  page.on("requestfinished", req => finish(req, false));
  page.on("requestfailed", req => finish(req, true));
  page.on("pageerror", error => pageErrors.push(error.name));

  await page.addInitScript(({ selector, bodySelector }) => {
    const sample = window.perfScreen = { first: null, bodyFirst: null, busy: 0, lcp: 0 };
    const visible = el => el?.checkVisibility({ visibilityProperty: true });
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) sample.lcp = entry.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    setInterval(() => {
      if (!document.body) return;
      const t = performance.now();
      const find = q => q && [...document.querySelectorAll(q)].some(visible);
      const busy = find('[aria-busy="true"],[class*="skeleton"],.task-checking,.task-list-checking,.task-list-loading')
        || [...document.querySelectorAll('[role="status"],.read-status')].some(node => visible(node) && /불러오는 중|확인하고 있어요|여는 중/.test(node.textContent));
      if (busy) sample.busy = t;
      if (sample.first === null && find(selector)) sample.first = t;
      if (sample.bodyFirst === null && find(bodySelector)) sample.bodyFirst = t;
    }, 25);
  }, { selector: row, bodySelector: bodyRow });
  return {
    sample: async () => {
      const started = Date.now();
      navigationStarted = started;
      lastActivity = started;
      const limitMs = observation?.limitMs ?? 25000;
      let navigation, issue, measured, stopReason;
      try {
        navigation = (await page.goto(base + path.replace("@product", selectedProduct), { waitUntil: "commit", timeout: 18000 }))?.status();
        if (observation) milestones.documentCommitMs = elapsed();
        do {
          await delay(60);
          measured = await page.evaluate(() => ({
            ...window.perfScreen, now: performance.now(), origin: performance.timeOrigin,
            readyState: document.readyState,
            fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
            lastApi: performance.getEntriesByType("resource")
              .reduce((last, entry) => new URL(entry.name).pathname.startsWith("/v1/") ? Math.max(last, entry.responseEnd) : last, 0),
            errors: [...document.querySelectorAll('[role="alert"],.task-list-recheck,[data-state="failed"]')]
              .filter(e => e.checkVisibility()).length,
          }));
          if ((!observation || observation.legacy) && Date.now() - lastActivity > 5000 && [...requests.values()].every(r => r.ended)
            && measured.now - measured.busy <= 600) { issue = "표시 대기 지속"; break; }
          if (measured.now - measured.busy > 600 && Date.now() - lastActivity > 600
            && [...requests.values()].every(r => r.ended)) {
            const hasRow = measured.first !== null && (!bodyRow || measured.bodyFirst !== null);
            const hasError = measured.errors > 0 || [...requests.values()].some(r => r.status >= 400);
            if (hasRow || hasError || ((!observation || observation.legacy) && measured.now > 3500)) {
              stopReason = hasRow ? "row" : hasError ? "error" : "legacy-idle";
              break;
            }
          }
        } while (elapsed() < limitMs);
        if (!stopReason) stopReason = issue ? "legacy-loading" : "observation-limit";
      } catch (error) {
        issue = error.name;
        stopReason = navigation ? "page-error" : "document-error";
      }
      const api = [...requests.values()].map(r => ({ ...r, start: r.epochStart > 0 && measured ? r.epochStart - measured.origin : null }));
      const valid = measured && navigation === 200 && !issue && !pageErrors.length && !measured.errors
        && measured.first !== null && (!bodyRow || measured.bodyFirst !== null)
        && elapsed() < limitMs && api.every(r => r.ended && (r.status >= 200 && r.status < 300 || r.failure === "net::ERR_ABORTED"));
      const all = valid ? Math.max(measured.first, measured.bodyFirst ?? 0, measured.busy, measured.lastApi,
        ...api.map(r => (r.start ?? 0) + (r.ms ?? 0))) : null;
      return { screen: screenName, incomplete: Boolean(incomplete), started,
        first: measured?.first ?? null, bodyFirst: measured?.bodyFirst ?? null, all, lastBusy: measured?.busy, lcp: measured?.lcp,
        fcp: measured?.fcp, documentMs: await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.responseStart).catch(() => null),
        navigation, issue, alerts: measured?.errors, pageErrors, api,
        ...(observation ? { observer: { ...milestones, limitMs, elapsedMs: elapsed(), stopReason, readyState: measured?.readyState } } : {}) };
    },
    close: () => context.close(),
  };
}
