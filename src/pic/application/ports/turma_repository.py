from abc import ABC, abstractmethod

from src.pic.domain.models.turma import RegiaoTurma, TurmaAcompanhamento


class ITurmaRepository(ABC):
    @abstractmethod
    async def list_turmas(self) -> list[TurmaAcompanhamento]:
        """Turmas disponíveis (sem ``deleted_at``), por ``created_at DESC``."""

    @abstractmethod
    async def get(self, turma_id: int) -> TurmaAcompanhamento | None:
        """Uma turma disponível por id, ou ``None``."""

    @abstractmethod
    async def exists_nome(self, nome: str) -> bool:
        """True se já existe turma disponível com esse nome (case-insensitive)."""

    @abstractmethod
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
        """Persiste e devolve a turma criada (com ``created_by_nome``)."""

    @abstractmethod
    async def soft_delete(self, turma_id: int) -> bool:
        """Marca ``deleted_at``; False se já ausente/excluída."""
