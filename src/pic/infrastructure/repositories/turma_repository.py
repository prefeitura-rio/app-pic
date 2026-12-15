"""Repositório Postgres das turmas de acompanhamento.

Tabela local (write of record), sem push para o data-proxy — ver
``db/models.py::TurmaAcompanhamentoRow``. ``created_by_nome`` é resolvido
por join em ``users.nome`` no read (o nome nunca é persistido na turma).
"""

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from src.pic.application.ports.turma_repository import ITurmaRepository
from src.pic.domain.errors import ConflictError
from src.pic.domain.models.turma import RegiaoTurma, TurmaAcompanhamento
from src.pic.infrastructure.db.engine import get_session
from src.pic.infrastructure.db.models import TurmaAcompanhamentoRow, User


def _to_domain(
    row: TurmaAcompanhamentoRow, created_by_nome: str | None
) -> TurmaAcompanhamento:
    return TurmaAcompanhamento(
        id=row.id,
        nome=row.nome,
        camada=row.camada,
        regioes=[RegiaoTurma(**r) for r in (row.regioes or [])],
        grupos=list(row.grupos or []),
        status=list(row.status or []),
        cohortes=list(row.cohortes or []),
        created_by=row.created_by,
        created_by_nome=created_by_nome,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


class TurmaRepository(ITurmaRepository):
    async def list_turmas(self) -> list[TurmaAcompanhamento]:
        async with get_session() as session:
            result = await session.execute(
                select(TurmaAcompanhamentoRow, User.nome)
                .select_from(TurmaAcompanhamentoRow)
                .outerjoin(User, User.cpf == TurmaAcompanhamentoRow.created_by)
                .where(TurmaAcompanhamentoRow.deleted_at.is_(None))
                .order_by(TurmaAcompanhamentoRow.created_at.desc())
            )
            rows = result.all()
        return [_to_domain(row, nome) for row, nome in rows]

    async def get(self, turma_id: int) -> TurmaAcompanhamento | None:
        async with get_session() as session:
            result = await session.execute(
                select(TurmaAcompanhamentoRow, User.nome)
                .select_from(TurmaAcompanhamentoRow)
                .outerjoin(User, User.cpf == TurmaAcompanhamentoRow.created_by)
                .where(
                    TurmaAcompanhamentoRow.id == turma_id,
                    TurmaAcompanhamentoRow.deleted_at.is_(None),
                )
            )
            row = result.first()
        return _to_domain(row[0], row[1]) if row else None

    async def exists_nome(self, nome: str) -> bool:
        async with get_session() as session:
            count = await session.scalar(
                select(func.count())
                .select_from(TurmaAcompanhamentoRow)
                .where(
                    TurmaAcompanhamentoRow.deleted_at.is_(None),
                    func.lower(TurmaAcompanhamentoRow.nome) == nome.strip().lower(),
                )
            )
        return bool(count)

    async def create(
        self,
        *,
        nome: str,
        camada: str,
        regioes: list[RegiaoTurma],
        grupos: list[str],
        status: list[str],
        cohortes: list[str],
        created_by: str,
    ) -> TurmaAcompanhamento:
        try:
            async with get_session() as session:
                row = TurmaAcompanhamentoRow(
                    nome=nome,
                    camada=camada,
                    regioes=[r.model_dump() for r in regioes],
                    grupos=grupos,
                    status=status,
                    cohortes=cohortes,
                    created_by=created_by,
                    updated_by=created_by,
                )
                session.add(row)
                await session.flush()
                await session.refresh(row)
                created_by_nome = await session.scalar(
                    select(User.nome).where(User.cpf == created_by)
                )
                await session.commit()
        except IntegrityError as exc:
            raise ConflictError("Já existe uma turma com esse nome") from exc
        return _to_domain(row, created_by_nome)

    async def soft_delete(self, turma_id: int) -> bool:
        async with get_session() as session:
            result = await session.execute(
                update(TurmaAcompanhamentoRow)
                .where(
                    TurmaAcompanhamentoRow.id == turma_id,
                    TurmaAcompanhamentoRow.deleted_at.is_(None),
                )
                .values(deleted_at=func.now(), updated_at=func.now())
            )
            await session.commit()
        return result.rowcount == 1
