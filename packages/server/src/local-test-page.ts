/** A local diagnostic entry only; product screens remain owned by their feature PRs. */
export function localTestPage(flow: string): string {
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>sellerOrder 시험용 로그인</title>
<h1>시험용 로그인</h1><p>이 컴퓨터의 격리된 합성 계정으로 시험합니다. 실제 카카오 계정이나 비밀번호는 사용하지 않습니다.</p>
<form method="post" action="/v1/auth/local-test/login"><input type="hidden" name="flow" value="${flow}">
<label>시험 계정 이름 <input name="label" value="seller" pattern="[a-z0-9_-]{1,32}" maxlength="32" required autocomplete="off"></label><button>시험 계정으로 로그인</button></form>
<section id="consents" hidden><h2>가입 동의</h2><p>아래 문서는 합성 시험용 문서입니다.</p><form id="consent-form"><div id="documents"></div><button>동의하고 시작</button></form></section>
<section id="session" hidden><h2>대표 세션</h2><p>로그인되었습니다. 상품 업무 화면은 해당 기능 개발에서 이어집니다.</p><button id="check">세션 확인</button> <button id="logout">로그아웃</button><pre id="session-detail"></pre></section><p id="status" role="status"></p>
<script>
const status = document.querySelector('#status');
const sessionView = document.querySelector('#session');
const consentView = document.querySelector('#consents');
let context, current, key;
async function message(response) {
  const body = await response.json();
  status.textContent = ({SIGNUP_CONSENT_REQUIRED:'필수 약관 두 항목을 확인해 주세요.', RECONSENT_CONSENT_REQUIRED:'변경된 필수 약관 두 항목을 확인해 주세요.',
    CONSENT_VERSION_CONFLICT:'약관이 변경되었습니다. 페이지를 다시 열고 확인해 주세요.', CSRF_INVALID:'페이지를 다시 열고 시도해 주세요.',
    RECONSENT_REQUIRED:'변경된 약관을 확인하려면 다시 로그인해 주세요.'})[body.code] ?? '요청을 처리하지 못했습니다. 다시 로그인한 뒤 시도해 주세요.';
}
async function refresh() {
  const response = await fetch('/v1/session', {cache:'no-store'});
  if (response.ok) { current = await response.json(); sessionView.hidden = false; consentView.hidden = true; document.querySelector('#session-detail').textContent = JSON.stringify({role:current.role, serverTime:current.serverTime}, null, 2); return; }
  sessionView.hidden = true;
  const documents = await fetch('/v1/auth/consents', {cache:'no-store'});
  if (!documents.ok) { consentView.hidden = true; return; }
  context = await documents.json(); consentView.hidden = false;
  consentView.querySelector('h2').textContent = context.purpose === 'signup' ? '가입 동의' : '필수 문서 재동의';
  const container = document.querySelector('#documents'); container.replaceChildren();
  for (const [name, title] of [['terms','이용약관'],['privacyPolicy','개인정보 처리방침'],['productUpdates','새 기능 소식']]) {
    if (context.purpose !== 'signup' && name === 'productUpdates') continue;
    const doc = context.documents[name], heading = document.createElement('h3'), text = document.createElement('pre'), label = document.createElement('label'), check = document.createElement('input');
    heading.textContent = title + ' (' + doc.version + ')'; text.textContent = doc.content; check.type = 'checkbox'; check.name = name;
    label.append(check, ' ' + title + ' 동의 (' + (doc.required ? '필수' : '선택') + ')'); container.append(heading, text, label);
  }
}
document.querySelector('#consent-form').addEventListener('change', () => { key = undefined; });
document.querySelector('#consent-form').addEventListener('submit', async event => {
  event.preventDefault(); if (!context) return; key ??= crypto.randomUUID();
  const form = new FormData(event.target), signup = context.purpose === 'signup';
  const body = {termsVersion:context.documents.terms.version, termsAccepted:form.has('terms'), privacyPolicyVersion:context.documents.privacyPolicy.version, privacyPolicyAccepted:form.has('privacyPolicy')};
  if (signup) { body.productUpdatesNoticeVersion = context.documents.productUpdates.version; body.productUpdatesAccepted = form.has('productUpdates'); }
  const response = await fetch(signup ? '/v1/auth/signup/consents' : '/v1/auth/reconsents', {method:'POST', headers:{'content-type':'application/json','idempotency-key':key,[signup ? 'x-signup-csrf-token' : 'x-reconsent-csrf-token']:context.csrfToken}, body:JSON.stringify(body)});
  if (response.ok) { status.textContent = '동의가 반영되었습니다.'; await refresh(); } else { await message(response); }
});
document.querySelector('#check').addEventListener('click', refresh);
document.querySelector('#logout').addEventListener('click', async () => {
  const response = await fetch('/v1/auth/logout', {method:'POST', headers:{'x-csrf-token':current.csrfToken,'idempotency-key':crypto.randomUUID()}});
  if (response.ok) { status.textContent = '로그아웃되었습니다.'; await refresh(); } else await message(response);
});
refresh().catch(() => { status.textContent = '연결을 확인한 뒤 다시 시도해 주세요.'; });
</script></html>`;
}
