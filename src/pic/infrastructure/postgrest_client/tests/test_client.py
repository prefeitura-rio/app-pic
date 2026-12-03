import httpx
import pytest
from postgrest.exceptions import APIError

from src.pic.infrastructure.postgrest_client import client as client_module
from src.pic.infrastructure.postgrest_client.client import (
    PostgrestClient,
    close_postgrest_client,
    get_postgrest_client,
)
from src.pic.infrastructure.postgrest_client.config import PostgrestClientConfig

CONFIG = PostgrestClientConfig(
    base_url="https://data-proxy.example/",
    schema="app_pequenos_cariocas",
    token_url="https://keycloak.example/token",
    client_id="pic-client",
    client_secret="pic-secret",
)


def fake_data_proxy(*, valid_token: str = "good-token"):
    """Fakes both the Keycloak token endpoint and the data-proxy API behind
    one MockTransport, keyed by host. Records every non-token request."""
    requests: list[httpx.Request] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "keycloak.example":
            return httpx.Response(
                200, json={"access_token": valid_token, "expires_in": 3600}
            )

        requests.append(request)
        if request.headers.get("authorization") != f"Bearer {valid_token}":
            return httpx.Response(
                401,
                json={
                    "message": "unauthorized",
                    "code": "401",
                    "hint": None,
                    "details": None,
                },
            )

        if request.url.path == "/rpc/promote_user":
            return httpx.Response(200, json={"promoted": True})

        if request.method == "POST":
            return httpx.Response(201, json=[{"id": 1, **(request_json(request))}])

        return httpx.Response(200, json=[{"id": 1, "cpf": "12345678900"}])

    handler.requests = requests  # type: ignore[attr-defined]
    return handler


def request_json(request: httpx.Request) -> dict:
    import json

    return json.loads(request.content or b"{}")


def make_client(handler) -> PostgrestClient:
    return PostgrestClient(CONFIG, transport=httpx.MockTransport(handler))


async def test_table_select_is_authenticated_and_scoped_to_schema():
    handler = fake_data_proxy()
    client = make_client(handler)

    result = await client.table("access_policy").select("*").execute()

    assert result.data == [{"id": 1, "cpf": "12345678900"}]
    sent = handler.requests[0]
    assert sent.headers["accept-profile"] == "app_pequenos_cariocas"
    assert sent.headers["authorization"] == "Bearer good-token"

    await client.aclose()


async def test_table_insert_sends_json_body_to_configured_schema():
    handler = fake_data_proxy()
    client = make_client(handler)

    result = await (
        client.table("access_policy")
        .insert({"cpf": "12345678900", "unit_type": "cras"})
        .execute()
    )

    assert result.data[0]["cpf"] == "12345678900"
    sent = handler.requests[0]
    assert sent.headers["content-profile"] == "app_pequenos_cariocas"

    await client.aclose()


async def test_rpc_calls_the_named_procedure_with_params():
    handler = fake_data_proxy()
    client = make_client(handler)

    result = await client.rpc("promote_user", {"cpf": "12345678900"}).execute()

    assert result.data == {"promoted": True}
    sent = handler.requests[0]
    assert sent.url.path == "/rpc/promote_user"

    await client.aclose()


async def test_request_without_valid_token_raises_api_error():
    handler = fake_data_proxy(valid_token="right-token")
    client = make_client(handler)
    # Force a bad cached token so the fake server rejects the request.
    client._auth._token = "wrong-token"
    client._auth._expires_at = float("inf")

    with pytest.raises(APIError):
        await client.table("access_policy").select("*").execute()

    await client.aclose()


async def test_for_schema_shares_auth_and_scopes_to_the_new_schema():
    handler = fake_data_proxy()
    client = make_client(handler)

    rls_client = client.for_schema("rls")
    await rls_client.from_("access_policy").select("*").execute()

    sent = handler.requests[0]
    assert sent.headers["accept-profile"] == "rls"
    assert sent.headers["authorization"] == "Bearer good-token"

    await client.aclose()


async def test_for_schema_does_not_leak_into_the_original_schema():
    handler = fake_data_proxy()
    client = make_client(handler)

    client.for_schema("rls")
    await client.table("access_policy").select("*").execute()

    sent = handler.requests[0]
    assert sent.headers["accept-profile"] == "app_pequenos_cariocas"

    await client.aclose()


async def test_with_user_token_overrides_bearer_and_resets_afterward():
    tokens: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "keycloak.example":
            return httpx.Response(
                200, json={"access_token": "client-token", "expires_in": 3600}
            )
        tokens.append(request.headers.get("authorization", ""))
        return httpx.Response(200, json=[{"id": 1}])

    client = PostgrestClient(CONFIG, transport=httpx.MockTransport(handler))

    async with client.with_user_token("user-jwt"):
        await client.table("access_policy").select("*").execute()

    assert tokens[0] == "Bearer user-jwt"

    # Outside the block the client falls back to the client_credentials token.
    await client.table("access_policy").select("*").execute()
    assert tokens[1] == "Bearer client-token"

    await client.aclose()


async def test_with_user_token_none_keeps_client_credentials():
    tokens: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "keycloak.example":
            return httpx.Response(
                200, json={"access_token": "client-token", "expires_in": 3600}
            )
        tokens.append(request.headers.get("authorization", ""))
        return httpx.Response(200, json=[{"id": 1}])

    client = PostgrestClient(CONFIG, transport=httpx.MockTransport(handler))

    async with client.with_user_token(None):
        await client.table("access_policy").select("*").execute()

    assert tokens[0] == "Bearer client-token"

    await client.aclose()


async def test_get_postgrest_client_returns_singleton(monkeypatch):
    monkeypatch.setattr(client_module, "load_config", lambda: CONFIG)
    client_module._client = None

    first = await get_postgrest_client()
    second = await get_postgrest_client()

    assert first is second

    await close_postgrest_client()


async def test_close_postgrest_client_resets_singleton(monkeypatch):
    monkeypatch.setattr(client_module, "load_config", lambda: CONFIG)
    client_module._client = None

    first = await get_postgrest_client()
    await close_postgrest_client()
    assert client_module._client is None

    second = await get_postgrest_client()
    assert second is not first

    await close_postgrest_client()


@pytest.mark.asyncio
async def test_filtro_com_espaco_vai_como_porcento_20():
    """Regressão do '+' na query: o gateway nginx/njs do staging entrega '+'
    literal ao PostgREST, então espaços em filtros precisam ir como '%20'."""
    handler = fake_data_proxy()
    client = PostgrestClient(CONFIG, transport=httpx.MockTransport(handler))

    async with client.with_user_token("good-token"):
        query = (
            client.table("endpoint_vg_protocolos")
            .select("protocolo_id")
            .eq("bairro", "Senador Camará")
        )
        await query.execute()

    sent = handler.requests[-1]
    assert b"+" not in sent.url.query
    assert b"eq.Senador%20Camar%C3%A1" in sent.url.query

    await client.aclose()


async def test_reader_config_builds_a_project_schema_url(monkeypatch):
    from src.config import env
    from src.pic.infrastructure.postgrest_client.config import load_config

    monkeypatch.setattr(env, "DATA_PROXY_PROJECT", "alpha", raising=False)
    monkeypatch.setattr(env, "DATA_PROXY_SCHEMA", "items")
    monkeypatch.setattr(env, "DATA_PROXY_API_URL", "https://data-proxy.example/")
    handler = fake_data_proxy()
    client = PostgrestClient(load_config(), transport=httpx.MockTransport(handler))
    async with client.with_user_token("good-token"):
        await client.table("records").select("id").execute()
    assert handler.requests[0].url.path == "/alpha/items/records"
    await client.aclose()


async def test_reader_token_does_not_override_policy_credentials():
    from dataclasses import replace

    requests = []

    async def handler(request):
        if request.url.host == "keycloak.example":
            return httpx.Response(
                200, json={"access_token": "policy-token", "expires_in": 3600}
            )
        requests.append(request)
        return httpx.Response(200, json=[])

    reader = PostgrestClient(CONFIG, transport=httpx.MockTransport(handler))
    writer = PostgrestClient(
        replace(
            CONFIG,
            base_url="https://management.example/",
            schema="access",
            client_id="policy-writer",
        ),
        transport=httpx.MockTransport(handler),
    )
    async with reader.with_user_token("user-token"):
        await reader.table("records").select("id").execute()
        await writer.table("policy").select("scope").execute()
    assert requests[0].headers["authorization"] == "Bearer user-token"
    assert requests[1].headers["authorization"] == "Bearer policy-token"
    assert requests[1].url.host == "management.example"
    assert requests[1].headers["accept-profile"] == "access"
    await reader.aclose()
    await writer.aclose()


async def test_policy_config_uses_internal_endpoint_and_dedicated_credentials(
    monkeypatch,
):
    from src.config import env
    from src.pic.infrastructure.postgrest_client.config import load_policy_config

    monkeypatch.setattr(env, "DATA_PROXY_MANAGEMENT_URL", "https://management.example/")
    monkeypatch.setattr(env, "DATA_PROXY_POLICY_CLIENT_ID", "policy-writer")
    monkeypatch.setattr(
        env, "DATA_PROXY_POLICY_CLIENT_SECRET", "synthetic-policy-secret"
    )
    config = load_policy_config()
    assert config.base_url == "https://management.example/"
    assert config.schema == "access"
    assert config.client_id == "policy-writer"
    assert config.client_secret == "synthetic-policy-secret"


async def test_shutdown_closes_both_singletons(monkeypatch):
    from dataclasses import replace

    monkeypatch.setattr(client_module, "load_config", lambda: CONFIG)
    monkeypatch.setattr(
        client_module,
        "load_policy_config",
        lambda: replace(
            CONFIG, schema="access", base_url="https://management.example/"
        ),
    )
    await close_postgrest_client()
    reader = await get_postgrest_client()
    writer = await client_module.get_policy_postgrest_client()
    assert reader is not writer
    assert writer is await client_module.get_policy_postgrest_client()
    await close_postgrest_client()
    assert reader._http_client.is_closed
    assert writer._http_client.is_closed
    assert reader._auth._token_http_client.is_closed
    assert writer._auth._token_http_client.is_closed
    assert client_module._client is None
    assert client_module._policy_client is None
