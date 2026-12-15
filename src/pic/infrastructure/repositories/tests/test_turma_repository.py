"""Testes do TurmaRepository com SQLite in-memory (sem Postgres real)."""

from contextlib import asynccontextmanager

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from src.pic.domain.models.turma import RegiaoTurma, TurmaAcompanhamento
from src.pic.infrastructure.db.models import TurmaAcompanhamentoRow, User
from src.pic.infrastructure.repositories import turma_repository as tr
from src.pic.infrastructure.repositories.turma_repository import TurmaRepository


@pytest.fixture
async def repo(monkeypatch):
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(User.__table__.create)
        await conn.run_sync(TurmaAcompanhamentoRow.__table__.create)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    @asynccontextmanager
    async def _session():
        async with factory() as session:
            yield session

    monkeypatch.setattr(tr, "get_session", _session)

    async with factory() as session:
        session.add(User(cpf="12345678901", nome="Maria Silva"))
        await session.commit()

    yield TurmaRepository()
    await engine.dispose()


async def _criar(repo: TurmaRepository, nome: str = "Turma A") -> TurmaAcompanhamento:
    return await repo.create(
        nome=nome,
        camada="bairro",
        regioes=[RegiaoTurma(id="b1", nome="Freguesia")],
        grupos=["Criança"],
        status=["Ativo"],
        cohortes=[],
        created_by="12345678901",
    )


async def test_create_resolve_created_by_nome(repo):
    turma = await _criar(repo)
    assert turma.id is not None
    assert turma.created_by_nome == "Maria Silva"
    assert turma.regioes == [RegiaoTurma(id="b1", nome="Freguesia")]


async def test_list_ignora_excluidas(repo):
    a = await _criar(repo, "Turma A")
    b = await _criar(repo, "Turma B")
    assert await repo.soft_delete(a.id) is True

    turmas = await repo.list_turmas()
    ids = {t.id for t in turmas}
    assert ids == {b.id}


async def test_get_e_soft_delete(repo):
    turma = await _criar(repo)
    assert (await repo.get(turma.id)) is not None

    assert await repo.soft_delete(turma.id) is True
    assert await repo.get(turma.id) is None
    # idempotente: segunda chamada não encontra mais a turma viva
    assert await repo.soft_delete(turma.id) is False


async def test_exists_nome_case_insensitive(repo):
    await _criar(repo, "Turma A")
    assert await repo.exists_nome("turma a") is True
    assert await repo.exists_nome("Turma B") is False
