"""Testes das validações do domínio de turmas."""

import pytest

from src.core.security.permissions_models import UserPermissions
from src.pic.application.use_cases.turmas import validation as v
from src.pic.application.use_cases.turmas.validation import (
    TurmaValidationError,
    ensure_central,
    resolve_regioes,
    validar_regioes_por_id,
    validate_camada,
    validate_cohortes,
    validate_grupos_status,
    validate_nome,
    validate_regioes,
)
from src.pic.domain.errors import ForbiddenError
from src.pic.domain.models.filters import FilterOption
from src.pic.domain.models.turma import RegiaoTurma


def _perms(**overrides) -> UserPermissions:
    base = {"cpf": "00000000000", "is_super_admin": False, "secretarias_acesso": []}
    base.update(overrides)
    return UserPermissions(**base)


def _regiao(id_: str, nome: str = "") -> RegiaoTurma:
    return RegiaoTurma(id=id_, nome=nome or id_)


# ---------------------------------------------------------------------------
# ensure_central
# ---------------------------------------------------------------------------


def test_ensure_central_super_admin():
    ensure_central(_perms(is_super_admin=True))


def test_ensure_central_tres_secretarias():
    ensure_central(_perms(secretarias_acesso=["SME", "SMS", "SMAS"]))


@pytest.mark.parametrize(
    "permissions",
    [
        None,
        _perms(),
        _perms(secretarias_acesso=["SME", "SMS"]),  # 2 de 3 → 403
        _perms(secretarias_acesso=["SME"]),
    ],
)
def test_ensure_central_forbidden(permissions):
    with pytest.raises(ForbiddenError):
        ensure_central(permissions)


# ---------------------------------------------------------------------------
# estruturais
# ---------------------------------------------------------------------------


def test_validate_nome_ok():
    assert validate_nome("  Freguesia e Pechincha  ") == "Freguesia e Pechincha"


@pytest.mark.parametrize("nome", ["", "ab", "a" * 121])
def test_validate_nome_invalido(nome):
    with pytest.raises(TurmaValidationError):
        validate_nome(nome)


def test_validate_camada():
    assert validate_camada("bairro") == "bairro"
    with pytest.raises(TurmaValidationError):
        validate_camada("municipio")


def test_validate_regioes_vazia():
    with pytest.raises(TurmaValidationError):
        validate_regioes([])


def test_validate_regioes_acima_do_limite():
    with pytest.raises(TurmaValidationError):
        validate_regioes([_regiao(str(i)) for i in range(301)])


def test_validate_regioes_duplicada_e_id_vazio():
    with pytest.raises(TurmaValidationError):
        validate_regioes([_regiao("a"), _regiao("a")])
    with pytest.raises(TurmaValidationError):
        validate_regioes([_regiao("   ")])


def test_validate_grupos_status():
    validate_grupos_status(["Criança"], ["Ativo", "Inativo"])
    with pytest.raises(TurmaValidationError):
        validate_grupos_status(["Adolescente"], [])
    with pytest.raises(TurmaValidationError):
        validate_grupos_status([], ["inativo"])


# ---------------------------------------------------------------------------
# regiões por id (geometria fake)
# ---------------------------------------------------------------------------


def _fake_geometria(camada: str) -> list[dict]:
    return [
        {"properties": {"id_bairro": "b1", "nome": "Freguesia"}},
        {"properties": {"id_bairro": "b2", "nome": "Pechincha"}},
    ]


def test_validar_regioes_por_id_reescreve_nome(monkeypatch):
    monkeypatch.setattr(v, "fetch_geometria_estatica", _fake_geometria)
    resultado = validar_regioes_por_id(
        "bairro", [RegiaoTurma(id="b1", nome="nome antigo")]
    )
    assert resultado == [RegiaoTurma(id="b1", nome="Freguesia")]


def test_validar_regioes_por_id_desconhecida(monkeypatch):
    monkeypatch.setattr(v, "fetch_geometria_estatica", _fake_geometria)
    with pytest.raises(TurmaValidationError) as exc:
        validar_regioes_por_id("bairro", [RegiaoTurma(id="b9", nome="X")])
    assert exc.value.fields["regioes_desconhecidas"] == ["b9"]


def test_resolve_regioes_separa_atuais_e_ausentes(monkeypatch):
    monkeypatch.setattr(v, "fetch_geometria_estatica", _fake_geometria)
    atuais, ausentes = resolve_regioes(
        "bairro",
        [RegiaoTurma(id="b1", nome="old"), RegiaoTurma(id="b9", nome="Sumiu")],
    )
    assert atuais == [RegiaoTurma(id="b1", nome="Freguesia")]
    assert ausentes == [RegiaoTurma(id="b9", nome="Sumiu")]


# ---------------------------------------------------------------------------
# cohortes (meses de ingresso)
# ---------------------------------------------------------------------------


class _FakeFilterOptions:
    def __init__(self, options: list[FilterOption], error: Exception | None = None):
        self.options = options
        self.error = error
        self.calls = 0

    async def execute(
        self, field, filters, permissions=None, user_token=None, bypass_cache=False
    ):
        self.calls += 1
        if self.error:
            raise self.error
        return self.options


def _meses(*iso: str) -> list[FilterOption]:
    return [FilterOption(id=m, label=m) for m in iso]


async def test_cohortes_ausentes_nao_chama_vocabulario():
    fake = _FakeFilterOptions([])
    await validate_cohortes([], fake, _perms(is_super_admin=True), None)
    assert fake.calls == 0


async def test_cohortes_acima_do_limite():
    with pytest.raises(TurmaValidationError):
        await validate_cohortes(
            [f"2026-{m:02d}-01" for m in range(1, 38)],
            _FakeFilterOptions([]),
            _perms(is_super_admin=True),
            None,
        )


async def test_cohortes_fora_do_vocabulario():
    fake = _FakeFilterOptions(_meses("2026-01-01", "2026-02-01"))
    with pytest.raises(TurmaValidationError):
        await validate_cohortes(
            ["2026-01-01", "2026-03-01"], fake, _perms(is_super_admin=True), None
        )


async def test_cohortes_validos():
    fake = _FakeFilterOptions(_meses("2026-01-01", "2026-02-01"))
    await validate_cohortes(
        ["2026-01-01", "2026-02-01"], fake, _perms(is_super_admin=True), None
    )
    assert fake.calls == 1
