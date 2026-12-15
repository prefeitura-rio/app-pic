from src.pic.application.ports.turma_repository import ITurmaRepository
from src.pic.application.use_cases.turmas.validation import ensure_central
from src.pic.domain.errors import NotFoundError


class DeleteTurmaUseCase:
    def __init__(self, repository: ITurmaRepository):
        self._repository = repository

    async def execute(self, permissions, turma_id: int) -> None:
        ensure_central(permissions)
        deleted = await self._repository.soft_delete(turma_id)
        if not deleted:
            raise NotFoundError("Turma não encontrada")
