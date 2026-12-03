"""Configuration for the data-proxy PostgREST client.

All values come from `src.config.env` (see plan.md section 7). Nothing here
reads the environment directly - that keeps this module trivial to construct
with fake values in tests.
"""

from dataclasses import dataclass

from src.config import env


@dataclass(frozen=True)
class PostgrestClientConfig:
    """Everything needed to talk to one data-proxy schema as one Keycloak client."""

    base_url: str
    """Public project/schema URL or internal PostgREST root, depending on the client."""

    schema: str
    """PostgREST profile. Public read routing comes from the project/schema URL."""

    token_url: str
    """Keycloak token endpoint for the client_credentials grant."""

    client_id: str
    """Keycloak client id. Its role claim determines the Postgres role PostgREST
    assumes. Reader and policy roles use separate clients."""

    client_secret: str


def load_config() -> PostgrestClientConfig:
    """Build the config from environment variables."""
    return PostgrestClientConfig(
        base_url=f"{env.DATA_PROXY_API_URL.rstrip('/')}/{env.DATA_PROXY_PROJECT}/{env.DATA_PROXY_SCHEMA}/",
        schema=env.DATA_PROXY_SCHEMA,
        token_url=env.DATA_PROXY_TOKEN_URL,
        client_id=env.DATA_PROXY_CLIENT_ID,
        client_secret=env.DATA_PROXY_CLIENT_SECRET,
    )


def load_policy_config() -> PostgrestClientConfig:
    """Use the internal PostgREST root and dedicated policy credentials."""
    return PostgrestClientConfig(
        base_url=env.DATA_PROXY_MANAGEMENT_URL,
        schema="access",
        token_url=env.DATA_PROXY_TOKEN_URL,
        client_id=env.DATA_PROXY_POLICY_CLIENT_ID,
        client_secret=env.DATA_PROXY_POLICY_CLIENT_SECRET,
    )
