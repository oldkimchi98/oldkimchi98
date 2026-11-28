"""Local optional API connection test. Sends no app data; stores no key."""

import re
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, Field


class ConnectionTest(BaseModel):
    provider: Literal["openai", "anthropic", "google"]
    model: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9._-]+$")


async def test_connection(provider, model, key, message="한국어로 연결 확인 완료라고 짧게 답하세요.", output_limit=128):
    if provider == "openai":
        url = "https://api.openai.com/v1/chat/completions"
        headers = {"Authorization": "Bearer " + key}
        payload = {
            "model": model,
            "messages": [{"role": "user", "content": message}],
            "max_completion_tokens": output_limit,
        }
    elif provider == "anthropic":
        url = "https://api.anthropic.com/v1/messages"
        headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}
        payload = {
            "model": model,
            "messages": [{"role": "user", "content": message}],
            "max_tokens": output_limit,
        }
    else:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        headers = {"x-goog-api-key": key}
        payload = {
            "contents": [{"parts": [{"text": message}]}],
            "generationConfig": {"maxOutputTokens": output_limit},
        }
    try:
        async with httpx.AsyncClient(timeout=45, follow_redirects=False) as client:
            response = await client.post(url, headers=headers, json=payload)
        if response.status_code >= 400:
            detail = {
                401: "키 인증 실패",
                403: "키 권한 또는 사용 지역 확인 필요",
                404: "모델 이름 또는 접근 권한 확인 필요",
                429: "요청 한도 또는 API 결제 상태 확인 필요",
            }.get(response.status_code, "제공업체 요청 실패")
            raise HTTPException(502, detail + " (HTTP " + str(response.status_code) + ")")
        data = response.json()
        if provider == "openai":
            text = data["choices"][0]["message"]["content"]
        elif provider == "anthropic":
            text = " ".join(p["text"] for p in data.get("content", []) if p.get("type") == "text")
        else:
            text = " ".join(
                p.get("text", "")
                for p in data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            )
        if not text:
            raise HTTPException(502, "텍스트 응답이 없습니다. 모델을 확인하세요.")
        return text.replace(key, "[삭제됨]")[:max(500, output_limit * 8)]
    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
        raise HTTPException(502, "연결에 실패했습니다. 키·모델·네트워크를 확인하세요.") from None


def install_personal_ai(app):
    router = APIRouter()

    @router.post("/api/v1/personal-ai/test")
    async def connection_test(
        body: ConnectionTest, request: Request, x_personal_ai_key: str = Header(default="")
    ):
        if request.client and request.client.host not in ("127.0.0.1", "::1", "testclient"):
            raise HTTPException(403, "로컬 PC에서만 사용할 수 있습니다.")
        origin = request.headers.get("origin")
        if origin and urlsplit(origin).netloc != request.headers.get("host"):
            raise HTTPException(403, "동일 화면에서 요청하세요.")
        key = x_personal_ai_key.strip()
        if not key or len(key) > 512 or not re.fullmatch(r"[!-~]+", key):
            raise HTTPException(400, "API 키를 입력하세요.")
        answer = await test_connection(body.provider, body.model, key)
        return {"answer": answer, "provider": body.provider, "model": body.model, "stored": False}

    app.include_router(router)
