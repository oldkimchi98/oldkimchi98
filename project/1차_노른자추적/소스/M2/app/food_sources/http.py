from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any


@dataclass(slots=True)
class HttpResponse:
    status: int
    headers: dict[str, str]
    body: bytes

    def json(self) -> dict[str, Any]:
        return json.loads(self.body.decode("utf-8"))


class HttpClient:
    def __init__(self, timeout_seconds: float = 20.0, max_retries: int = 2) -> None:
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self.user_agent = "FoodTrendRadar/0.1 (evidence collector)"

    def get(
        self,
        url: str,
        *,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> HttpResponse:
        if params:
            query = urllib.parse.urlencode(params, doseq=True)
            url = f"{url}{'&' if '?' in url else '?'}{query}"
        return self._request("GET", url, headers=headers)

    def post_json(
        self,
        url: str,
        payload: dict[str, Any],
        *,
        headers: dict[str, str] | None = None,
    ) -> HttpResponse:
        merged = {"Content-Type": "application/json"}
        if headers:
            merged.update(headers)
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        return self._request("POST", url, headers=merged, data=data)

    def _request(
        self,
        method: str,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        data: bytes | None = None,
    ) -> HttpResponse:
        safe_headers = {"Accept": "application/json, application/xml, text/xml;q=0.9, */*;q=0.8"}
        if headers:
            safe_headers.update(headers)
        safe_headers["User-Agent"] = self.user_agent

        last_error: Exception | None = None
        for attempt in range(self.max_retries + 1):
            request = urllib.request.Request(url, data=data, headers=safe_headers, method=method)
            try:
                with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                    return HttpResponse(
                        status=response.status,
                        headers=dict(response.headers.items()),
                        body=response.read(),
                    )
            except urllib.error.HTTPError as exc:
                body = exc.read().decode("utf-8", errors="replace")[:1000]
                last_error = RuntimeError(f"HTTP {exc.code}: {body}")
                if exc.code not in {429, 500, 502, 503, 504} or attempt >= self.max_retries:
                    raise last_error from exc
            except (urllib.error.URLError, TimeoutError) as exc:
                last_error = RuntimeError(f"network_error: {exc.reason if hasattr(exc, 'reason') else exc}")
                if attempt >= self.max_retries:
                    raise last_error from exc
            time.sleep(0.5 * (2**attempt))
        raise last_error or RuntimeError("unknown network error")

