"""E2E da API de turmas (roteamento + mapeamento de erros, com use cases fake)."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient

from src.core.security.jwt import get_current_user_permissions_v2, verify_jwt
from src.core.security.permissions_models import UserPermissions
from src.main import app
from src.pic.application.use_cases.turmas.validation import TurmaValidationError
from src.pic.domain.errors import ConflictError, ForbiddenError, NotFoundError
from src.pic.domain.models.turma import RegiaoTurma, TurmaAcompanhamento
from src.pic.infrastructure.postgrest_client.errors import PostgrestError
from src.pic.presentation.di import (
    get_create_turma_use_case,
    get_delete_turma_use_case,
    get_list_turmas_use_case,
)

_AGORA = datetime(2026, 12, 7, 13, 22, 10, tzinfo=UTC)


def _turma() -> TurmaAcompanhamento:
    return TurmaAcompanhamento(
        id=12,
        nome="Freguesia e Pechincha • Crianças",
        camada="bairro",
        regioes=[RegiaoTurma(id="b1", nome="Freguesia")],
        grupos=["Criança"],
        status=["Ativo"],
        created_by="12345678901",
        created_by_nome="Maria Silva",
        created_at=_AGORA,
        updated_at=_AGORA,
    )


class FakeList:
    def __init__(self, error=None):
        self.error = error

    async def execute(self, permissions):
        if self.error:
            raise self.error
        return [_turma()]


class FakeCreate:
    def __init__(self, error=None):
        self.error = error

    async def execute(self, permissions, request, user_token=None):
        if self.error:
            raise self.error
        return _turma()


class FakeDelete:
    def __init__(self, error=None):
        self.error = error

    async def execute(self, permissions, turma_id):
        if self.error:
            raise self.error


@pytest.fixture
def override_auth():
    app.dependency_overrides[verify_jwt] = lambda: {"preferred_username": "12345678901"}
    app.dependency_overrides[get_current_user_permissions_v2] = lambda: UserPermissions(
        cpf="12345678901",
        is_super_admin=True,
        secretarias_acesso=["SME", "SMS", "SMAS"],
    )
    yield
    app.dependency_overrides.clear()


@pytest.fixture
def override_use_cases():
    app.dependency_overrides[get_list_turmas_use_case] = lambda: FakeList()
    app.dependency_overrides[get_create_turma_use_case] = lambda: FakeCreate()
    app.dependency_overrides[get_delete_turma_use_case] = lambda: FakeDelete()
    yield
    app.dependency_overrides.clear()


@pytest.fixture
async def client(override_auth, override_use_cases):
    transport = ASGITransport(app=app)
    async with AsyncClient(
        transport=transport,
        base_url="http://test",
        headers={
            "Authorization": "Bearer fake-jwt-token",
            "X-Access-Token": "fake-access-token",
        },
    ) as ac:
        yield ac


async def test_list_200(client):
    resp = await client.get("/api/v2/monitoring/turmas")
    assert resp.status_code == 200
    body = resp.json()
    assert body["turmas"][0]["nome"] == "Freguesia e Pechincha • Crianças"
    assert body["turmas"][0]["regioes"][0] == {"id": "b1", "nome": "Freguesia"}
    assert body["turmas"][0]["regioes_ausentes"] == []


async def test_list_403(client, override_use_cases):
    app.dependency_overrides[get_list_turmas_use_case] = lambda: FakeList(
        error=ForbiddenError("acesso negado")
    )
    resp = await client.get("/api/v2/monitoring/turmas")
    assert resp.status_code == 403


async def test_create_201(client):
    resp = await client.post(
        "/api/v2/monitoring/turmas",
        json={
            "nome": "Turma X",
            "camada": "bairro",
            "regioes": [{"id": "b1", "nome": "Freguesia"}],
            "grupos": ["Criança"],
            "status": ["Ativo"],
        },
    )
    assert resp.status_code == 201
    assert resp.json()["id"] == 12


async def test_create_422_sem_regiao(client):
    resp = await client.post(
        "/api/v2/monitoring/turmas",
        json={"nome": "Turma X", "regioes": []},
    )
    assert resp.status_code == 422


async def test_create_422_detalhe_por_campo(client, override_use_cases):
    app.dependency_overrides[get_create_turma_use_case] = lambda: FakeCreate(
        error=TurmaValidationError({"regioes_desconhecidas": ["b9"]})
    )
    resp = await client.post(
        "/api/v2/monitoring/turmas",
        json={"nome": "Turma X", "regioes": [{"id": "b9", "nome": "X"}]},
    )
    assert resp.status_code == 422
    assert resp.json()["detail"] == {"regioes_desconhecidas": ["b9"]}


async def test_create_409(client, override_use_cases):
    app.dependency_overrides[get_create_turma_use_case] = lambda: FakeCreate(
        error=ConflictError("Já existe uma turma com esse nome")
    )
    resp = await client.post(
        "/api/v2/monitoring/turmas",
        json={"nome": "Turma X", "regioes": [{"id": "b1", "nome": "F"}]},
    )
    assert resp.status_code == 409


async def test_create_502(client, override_use_cases):
    app.dependency_overrides[get_create_turma_use_case] = lambda: FakeCreate(
        error=PostgrestError("data-proxy fora")
    )
    resp = await client.post(
        "/api/v2/monitoring/turmas",
        json={"nome": "Turma X", "regioes": [{"id": "b1", "nome": "F"}]},
    )
    assert resp.status_code == 502


async def test_delete_204(client):
    resp = await client.delete("/api/v2/monitoring/turmas/12")
    assert resp.status_code == 204


async def test_delete_404(client, override_use_cases):
    app.dependency_overrides[get_delete_turma_use_case] = lambda: FakeDelete(
        error=NotFoundError("Turma não encontrada")
    )
    resp = await client.delete("/api/v2/monitoring/turmas/999")
    assert resp.status_code == 404


async def test_delete_403(client, override_use_cases):
    app.dependency_overrides[get_delete_turma_use_case] = lambda: FakeDelete(
        error=ForbiddenError("Apenas quem criou a turma pode excluí-la")
    )
    resp = await client.delete("/api/v2/monitoring/turmas/12")
    assert resp.status_code == 403
