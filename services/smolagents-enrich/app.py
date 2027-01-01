import os
from typing import Any, Optional
import httpx
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from smolagents import OpenAIServerModel, ToolCallingAgent, tool

app = FastAPI(title="LeadPulse enrichment sidecar", docs_url=None, redoc_url=None)
TOKEN = os.environ.get("SMOLAGENTS_AUTH_TOKEN", "").strip()
if not TOKEN:
    raise RuntimeError("SMOLAGENTS_AUTH_TOKEN must be configured")

class LlmConfig(BaseModel):
    enabled: bool = False
    base_url: Optional[str] = None
    model_id: Optional[str] = None
    api_key: Optional[str] = None

class EnrichRequest(BaseModel):
    email: str
    domain: str
    source_url: str = ""
    is_free_webmail: bool = False
    cached_company: Optional[dict[str, Any]] = None
    searxng_url: str
    engines: list[str] = Field(default_factory=list)
    retry_limit: int = Field(default=2, ge=0, le=10)
    timeout_seconds: int = Field(default=25, ge=1, le=300)
    llm: LlmConfig = Field(default_factory=LlmConfig)

class EnrichResponse(BaseModel):
    full_name: Optional[str] = None
    job_title: Optional[str] = None
    company_name: Optional[str] = None
    industry: Optional[str] = None
    employee_count: Optional[int] = None
    location: Optional[str] = None
    linkedin_url: Optional[str] = None
    queries_used: int = 0

async def query_searxng(client: httpx.AsyncClient, base: str, query: str, engines: list[str], retries: int) -> list[dict[str, Any]]:
    for attempt in range(retries + 1):
        try:
            response = await client.get(
                base,
                params={"q": query, "engines": ",".join(engines), "format": "json"},
                headers={"X-Forwarded-For": "127.0.0.1", "X-Real-IP": "127.0.0.1"},
                follow_redirects=False,
            )
            response.raise_for_status()
            payload = response.json()
            results = payload.get("results", [])
            return results[:30] if isinstance(results, list) else []
        except (httpx.HTTPError, ValueError):
            if attempt >= retries:
                raise
    return []

def compact_context(results: list[dict[str, Any]]) -> str:
    return "\n".join(
        f"- {str(x.get('title',''))[:250]} | {str(x.get('content',''))[:600]} | {str(x.get('url',''))[:500]}"
        for x in results[:30]
    )

@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "component": "leadpulse-enrichment"}

@app.post("/enrich", response_model=EnrichResponse)
async def enrich(req: EnrichRequest, authorization: Optional[str] = Header(default=None)) -> EnrichResponse:
    if authorization != f"Bearer {TOKEN}":
        raise HTTPException(status_code=401, detail="unauthorized")
    timeout = httpx.Timeout(float(req.timeout_seconds))
    async with httpx.AsyncClient(timeout=timeout, trust_env=True) as client:
        results: list[dict[str, Any]] = []
        queries_used = 0
        results.extend(await query_searxng(client, req.searxng_url, f'"{req.email}"', req.engines, req.retry_limit))
        queries_used += 1
        if not req.is_free_webmail and req.cached_company is None:
            results.extend(await query_searxng(client, req.searxng_url, f'site:{req.domain} OR "{req.domain}"', req.engines, req.retry_limit))
            queries_used += 1

        cached = req.cached_company or {}
        inferred: dict[str, Any] = {}
        if req.llm.enabled and req.llm.base_url and req.llm.model_id:
            @tool
            def search_context() -> str:
                """Return the verified public search context for this lead."""
                return compact_context(results)
            model = OpenAIServerModel(
                model_id=req.llm.model_id,
                api_base=req.llm.base_url,
                api_key=req.llm.api_key or "local",
                timeout=float(req.timeout_seconds),
            )
            agent = ToolCallingAgent(tools=[search_context], model=model, max_steps=3)
            prompt = (
                "Extract only facts supported by the supplied search results. "
                "Return one JSON object with full_name, job_title, company_name, industry, "
                "employee_count (integer or null), location, linkedin_url. Use null when unknown. "
                f"Lead email: {req.email}; domain: {req.domain}. Cached company: {cached}. "
                f"Search results: {compact_context(results)}"
            )
            raw = str(agent.run(prompt))
            import json
            try:
                start, end = raw.find("{"), raw.rfind("}")
                if start >= 0 and end > start:
                    candidate = json.loads(raw[start:end+1])
                    if isinstance(candidate, dict):
                        inferred = candidate
            except (ValueError, TypeError):
                inferred = {}

        linkedin = next((str(item.get("url")) for item in results if "linkedin.com/" in str(item.get("url","")).lower()), None)
        return EnrichResponse(
            full_name=inferred.get("full_name") or cached.get("full_name"),
            job_title=inferred.get("job_title") or cached.get("job_title"),
            company_name=inferred.get("company_name") or cached.get("company_name"),
            industry=inferred.get("industry") or cached.get("industry"),
            employee_count=inferred.get("employee_count") or cached.get("employee_count"),
            location=inferred.get("location") or cached.get("location"),
            linkedin_url=inferred.get("linkedin_url") or cached.get("linkedin_url") or linkedin,
            queries_used=queries_used,
        )
