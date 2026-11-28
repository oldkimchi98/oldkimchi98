"""엔진 전달 창구: 화면의 /api/... 요청을 모두의리서치 엔진에 그대로 넘기고 답을 돌려준다.

왜 필요한가
- 엔진은 POST의 Origin 머리글이 엔진 자기 주소(127.0.0.1:4395)일 때만 받는다(API 약속서 1.1).
- 브라우저는 Django 주소에서 화면을 열므로, Django가 대신 보내면서 Origin을 엔진 주소로 바꿔 준다.

지키는 것
- 엔진 계산·문장은 건드리지 않는다. 받은 몸통(body)과 상태 코드를 그대로 돌려준다.
- 엔진 쿠키(mrn_owner, mrn_csrf)와 X-CSRF-Token만 오간다. Django 로그인 쿠키는 엔진에 보내지 않는다.
- 엔진의 보안 확인(X-CSRF-Token)을 그대로 쓰므로, 이 창구에만 Django CSRF 검사를 끈다.
"""
from http.cookies import SimpleCookie
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from django.conf import settings
from django.http import HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt

import json as _json   # T2·T3 (PM 2026-11-15)
import time as _time

from accounts import usage as _usage

ENGINE_COOKIES = ("mrn_owner", "mrn_csrf")
TIMEOUT = 60  # 초. 질문 카드 실행은 바로 id를 돌려주므로 길게 걸리는 요청은 드물다


def _engine_origin():
    u = urlsplit(settings.MRN_ENGINE_URL)
    return f"{u.scheme}://{u.netloc}"


@csrf_exempt
def forward(request, sub):
    if getattr(settings, "MRN_REQUIRE_LOGIN", False) and not request.user.is_authenticated:   # T2·T3 (PM 2026-11-15)
        return JsonResponse({"detail": "로그인이 필요해요."}, status=401)
    url = f"{settings.MRN_ENGINE_URL}/api/{sub}"
    if request.META.get("QUERY_STRING"):
        url += "?" + request.META["QUERY_STRING"]

    headers = {"Origin": _engine_origin(), "Accept": request.headers.get("Accept", "*/*")}
    if request.headers.get("Content-Type"):
        headers["Content-Type"] = request.headers["Content-Type"]
    if request.headers.get("X-CSRF-Token"):
        headers["X-CSRF-Token"] = request.headers["X-CSRF-Token"]
    cookies = {k: request.COOKIES[k] for k in ENGINE_COOKIES if k in request.COOKIES}
    owner = _usage.engine_owner(request)   # T2: 로그인한 계정마다 엔진 기록을 나눔
    if owner:
        cookies["mrn_owner"] = owner
    cookie = "; ".join(f"{k}={v}" for k, v in cookies.items())
    if cookie:
        headers["Cookie"] = cookie

    body = request.body if request.method not in ("GET", "HEAD") else None
    ai = _ai_before(request, sub, body)   # T3: AI 길잡이 사용 한도
    if ai and ai["body"] is not None:
        body = ai["body"]
    t0 = _time.monotonic()
    try:
        res = urlopen(Request(url, data=body, headers=headers, method=request.method), timeout=TIMEOUT)
    except HTTPError as e:
        res = e  # 4xx·5xx도 엔진이 준 오류 문장을 그대로 화면에 넘긴다
    except URLError:
        return JsonResponse({"detail": "엔진에 연결하지 못했어요. 엔진이 켜져 있는지 확인해 주세요."}, status=502)

    raw = res.read()
    if ai:
        raw = _ai_after(ai, sub, res.status, raw, _time.monotonic() - t0)
    out = HttpResponse(raw, status=res.status, content_type=res.headers.get("Content-Type", "application/json"))
    if res.headers.get("Content-Disposition"):
        out["Content-Disposition"] = res.headers["Content-Disposition"]
    for raw in res.headers.get_all("Set-Cookie") or []:
        for name, m in SimpleCookie(raw).items():
            if name in ENGINE_COOKIES and not (owner and name == "mrn_owner"):   # T2: 계정 owner는 화면이 정함
                out.set_cookie(name, m.value, path="/", samesite="Strict", httponly=name == "mrn_owner")
    return out


# ── B+ 전문가 모드 (PM 추가 2026-11-13) ──────────────────────────────────────
# 엔진의 전문가 모드 화면(/expert)과 그 화면이 쓰는 정적 파일(/static/*.css·js)을 Django가 대신 받아 와서
# 이 화면 틀 안(iframe)에 보인다. 엔진 계산·문장은 그대로이고, 주소 몇 곳만 이 화면 주소로 바꾼다.
#   - /static/…            → /engine-static/…   (Django 자기 static과 겹치지 않게)
#   - 쉬운 화면 링크 "/"     → 근거 리서치(/research/), 답 카드 "/#answer=번호" → /research/#/answer/번호
#   - 화면 틀에 이미 메뉴가 있으므로 엔진의 모드 막대는 숨기고, 색·글꼴은 expert-skin.css로 덧입힌다.
# API 호출(/api/…)은 원래 있던 forward()가 그대로 받는다.
import re as _re

from django.templatetags.static import static as _static
from django.urls import reverse as _reverse
from django.views.decorators.clickjacking import xframe_options_sameorigin
from django.views.decorators.http import require_GET

_ENGINE_STATIC_NAME = _re.compile(r"^[A-Za-z0-9_.-]+\.(css|js)$")
_ENGINE_DOWN = "엔진에 연결하지 못했어요. 엔진이 켜져 있는지 확인해 주세요."


def _engine_get(path):
    """엔진에서 GET으로 받아 (본문 bytes, Content-Type)을 돌려준다. 실패하면 None."""
    try:
        res = urlopen(Request(f"{settings.MRN_ENGINE_URL}{path}", headers={"Origin": _engine_origin()}), timeout=TIMEOUT)
    except HTTPError as e:
        return None if e.code >= 500 else (e.read(), e.headers.get("Content-Type", "text/plain"), e.code)
    except URLError:
        return None
    return res.read(), res.headers.get("Content-Type", "text/html; charset=utf-8"), res.status


@require_GET
@xframe_options_sameorigin
def expert_page(request):
    if getattr(settings, "MRN_REQUIRE_LOGIN", False) and not request.user.is_authenticated:   # T2·T3 (PM 2026-11-15)
        return HttpResponse("<p style='font:14px sans-serif;padding:24px'>로그인이 필요해요.</p>", status=401, content_type="text/html; charset=utf-8")
    got = _engine_get("/expert")
    if got is None:
        return HttpResponse(f"<p style='font:14px sans-serif;padding:24px'>{_ENGINE_DOWN}</p>",
                            status=502, content_type="text/html; charset=utf-8")
    body, ctype, status = got
    if status != 200:
        return HttpResponse(body, status=status, content_type=ctype)
    html = body.decode("utf-8")
    research = _reverse("pages:research")
    html = html.replace('href="/static/', 'href="/engine-static/').replace('src="/static/', 'src="/engine-static/')
    html = html.replace('href="/expert"', 'href="/engine/expert"')
    html = html.replace('href="/" ', f'href="{research}" target="_top" ')
    html = html.replace("</head>", f'<link rel="stylesheet" href="{_static("pages/css/pages/expert-skin.css")}">\n</head>', 1)
    html = html.replace("<body>", '<body class="in-shell">', 1)
    return HttpResponse(html, content_type="text/html; charset=utf-8")


@require_GET
def engine_static(request, name):
    if not _ENGINE_STATIC_NAME.match(name):
        return HttpResponse(status=404)
    got = _engine_get(f"/static/{name}")
    if got is None:
        return HttpResponse(status=502)
    body, ctype, status = got
    if status == 200 and name == "app.js":
        research = _reverse("pages:research")
        js = body.decode("utf-8")
        js = js.replace('href="/#answer=', f'target="_top" href="{research}#/answer/')
        js = js.replace("'/#answer=' + S.runId : '/'", f"'{research}#/answer/' + S.runId : '{research}'")
        body = js.encode("utf-8")
    out = HttpResponse(body, status=status, content_type=ctype)
    out["Cache-Control"] = "no-cache"
    return out


# ── AI 길잡이 사용 한도 (T2·T3 (PM 2026-11-15)) ─────────────────────────────
# 엔진에서 AI 모델을 부를 수 있는 두 곳(/api/guide/translate, /api/agent/plan)만 본다.
# 한도에 닿았으면 use_model 을 끄고 보내서 엔진이 규칙으로만 찾게 하고, 답에 ai_limit(이유)를 붙인다.
# 한도 안이면 그대로 보내고, 엔진 답을 보고 실제로 AI를 불렀을 때만 사용량을 센다. 답에는 ai_usage(남은 양)를 붙인다.
def _ai_before(request, sub, body):
    if request.method != "POST" or sub not in _usage.AI_PATHS:
        return None
    try:
        data = _json.loads(body or b"{}")
    except ValueError:
        return None
    if not isinstance(data, dict) or not _usage.wants_model(sub, data):
        return None
    key = _usage.who(request)
    st = _usage.status(key)
    if st["blocked"]:
        data["use_model"] = False
        return {"key": key, "blocked": True, "reason": st["reason"], "body": _json.dumps(data, ensure_ascii=False).encode()}
    return {"key": key, "blocked": False, "reason": None, "body": None}


def _ai_after(ai, sub, status, raw, secs):
    try:
        resp = _json.loads(raw)
    except ValueError:
        return raw
    if not isinstance(resp, dict):
        return raw
    if not ai["blocked"] and status < 400 and _usage.model_used(sub, resp):
        _usage.record(ai["key"], secs * 1000)
    st = _usage.status(ai["key"])
    if ai["blocked"]:
        resp["ai_limit"] = {"blocked": True, "reason": ai["reason"]}
    resp["ai_usage"] = {k: st[k] for k in ("calls_left", "seconds_left", "daily_calls", "daily_seconds")}
    return _json.dumps(resp, ensure_ascii=False).encode()
