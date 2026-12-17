"""Testes dos use cases de turmas (list/create/delete) com repositório fake."""

from datetime import UTC, datetime

import pytest

from src.core.security.permissions_models import UserPermissions
from src.pic.application.use_cases.turmas import validation as v
from src.pic.application.use_cases.turmas.create import CreateTurmaUseCase
from src.pic.application.use_cases.turmas.delete import DeleteTurmaUseCase
from src.pic.application.use_cases.turmas.list import ListTurmasUseCase
from src.pic.application.use_cases.turmas.validation import TurmaValidationError
from src.pic.domain.errors import ConflictError, ForbiddenError, NotFoundError
from src.pic.domain.models.filters import FilterOption
from src.pic.domain.models.turma import (
    RegiaoTurma,
    TurmaAcompanhamento,
    TurmaCreateRequest,
)

_AGORA = datetime(2026, 12, 7, 13, 22, 10, tzinfo=UTC)


def _perms(**overrides) -> UserPermissions:
    base = {
        "cpf": "12345678901",
        "is_super_admin": True,
        "secretarias_acesso": ["SME", "SMS", "SMAS"],
    }
    base.update(overrides)
    return UserPermissions(**base)


def _turma(**overrides) -> TurmaAcompanhamento:
    base = {
        "id": 1,
        "nome": "Turma X",
        "camada": "bairro",
        "regioes": [RegiaoTurma(id="b1", nome="Freguesia")],
        "grupos": ["Criança"],
        "status": ["Ativo"],
        "created_by": "12345678901",
        "created_by_nome": "Maria Silva",
        "created_at": _AGORA,
        "updated_at": _AGORA,
    }
    base.update(overrides)
    return TurmaAcompanhamento(**base)


class FakeRepo:
    def __init__(self, *, turmas=None, exists=False, deleted=True):
        self.turmas = turmas or []
        self.exists = exists
        self.deleted = deleted
        self.created_kwargs = None
        self.soft_deleted_ids = []

    async def list_turmas(self):
        return self.turmas

    async def get(self, turma_id):
        return next((t for t in self.turmas if t.id == turma_id), None)

    async def exists_nome(self, nome):
        return self.exists

    async def create(self, **kwargs):
        self.created_kwargs = kwargs
        return _turma(**kwargs)

    async def soft_delete(self, turma_id):
        self.soft_deleted_ids.append(turma_id)
        return self.deleted


class FakeFilterOptions:
    def __init__(self):
        self.calls = 0

    async def execute(
        self, field, filters, permissions=None, user_token=None, bypass_cache=False
    ):
        self.calls += 1
        self.field = field
        return [FilterOption(id="2026-01-01", label="2026-01-01")]


def _fake_geometria(camada: str) -> list[dict]:
    return [{"properties": {"id_bairro": "b1", "nome": "Freguesia"}}]


@pytest.fixture
def geometry(monkeypatch):
    monkeypatch.setattr(v, "fetch_geometria_estatica", _fake_geometria)


async def test_create_turma_sucesso(geometry):
    repo = FakeRepo()
    filtros = FakeFilterOptions()
    use_case = CreateTurmaUseCase(repository=repo, filter_options=filtros)
    request = TurmaCreateRequest(
        nome="  Turma X  ",
        camada="bairro",
        regioes=[RegiaoTurma(id="b1", nome="antigo")],
    )
    resultado = await use_case.execute(_perms(), request, user_token=None)
    assert resultado.nome == "Turma X"
    assert repo.created_kwargs["created_by"] == "12345678901"
    assert repo.created_kwargs["regioes"] == [RegiaoTurma(id="b1", nome="Freguesia")]
    assert filtros.calls == 0  # sem período → não chama o vocabulário


async def test_create_turma_nome_duplicado(geometry):
    repo = FakeRepo(exists=True)
    use_case = CreateTurmaUseCase(repository=repo, filter_options=FakeFilterOptions())
    request = TurmaCreateRequest(
        nome="Turma X", regioes=[RegiaoTurma(id="b1", nome="F")]
    )
    with pytest.raises(ConflictError):
        await use_case.execute(_perms(), request)


async def test_create_turma_regiao_desconhecida(geometry):
    repo = FakeRepo()
    use_case = CreateTurmaUseCase(repository=repo, filter_options=FakeFilterOptions())
    request = TurmaCreateRequest(
        nome="Turma X", regioes=[RegiaoTurma(id="b9", nome="X")]
    )
    with pytest.raises(TurmaValidationError) as exc:
        await use_case.execute(_perms(), request)
    assert exc.value.fields["regioes_desconhecidas"] == ["b9"]


async def test_create_turma_forbidden(geometry):
    repo = FakeRepo()
    use_case = CreateTurmaUseCase(repository=repo, filter_options=FakeFilterOptions())
    request = TurmaCreateRequest(
        nome="Turma X", regioes=[RegiaoTurma(id="b1", nome="F")]
    )
    with pytest.raises(ForbiddenError):
        await use_case.execute(
            _perms(is_super_admin=False, secretarias_acesso=["SME", "SMS"]), request
        )


async def test_create_turma_com_cohortes_chama_vocabulario(geometry):
    repo = FakeRepo()
    filtros = FakeFilterOptions()
    use_case = CreateTurmaUseCase(repository=repo, filter_options=filtros)
    request = TurmaCreateRequest(
        nome="Turma X",
        regioes=[RegiaoTurma(id="b1", nome="F")],
        cohortes=["2026-01-01"],
    )
    await use_case.execute(_perms(), request)
    assert filtros.calls == 1
    assert filtros.field == "cohorts"


async def test_list_turmas_resolve_nome_e_deriva(geometry):
    repo = FakeRepo(
        turmas=[
            _turma(
                regioes=[
                    RegiaoTurma(id="b1", nome="old"),
                    RegiaoTurma(id="b9", nome="Sumiu"),
                ]
            )
        ]
    )
    use_case = ListTurmasUseCase(repository=repo)
    turmas = await use_case.execute(_perms())
    assert turmas[0].regioes == [RegiaoTurma(id="b1", nome="Freguesia")]
    assert turmas[0].regioes_ausentes == [RegiaoTurma(id="b9", nome="Sumiu")]


async def test_delete_turma_sucesso():
    repo = FakeRepo(turmas=[_turma(id=1, created_by="12345678901")])
    use_case = DeleteTurmaUseCase(repository=repo)
    await use_case.execute(_perms(), 1)
    assert repo.soft_deleted_ids == [1]


async def test_delete_turma_inexistente():
    repo = FakeRepo()
    use_case = DeleteTurmaUseCase(repository=repo)
    with pytest.raises(NotFoundError):
        await use_case.execute(_perms(), 999)


async def test_delete_turma_forbidden():
    repo = FakeRepo()
    use_case = DeleteTurmaUseCase(repository=repo)
    with pytest.raises(ForbiddenError):
        await use_case.execute(
            _perms(is_super_admin=False, secretarias_acesso=["SME"]), 1
        )


async def test_delete_turma_nao_criador_forbidden():
    # Usuário central (super admin) que NÃO criou a turma → 403, sem exclusão.
    repo = FakeRepo(turmas=[_turma(id=1, created_by="99999999999")])
    use_case = DeleteTurmaUseCase(repository=repo)
    with pytest.raises(ForbiddenError):
        await use_case.execute(_perms(), 1)
    assert repo.soft_deleted_ids == []
