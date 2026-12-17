from src.pic.application.ports.turma_repository import ITurmaRepository
from src.pic.application.use_cases.turmas.validation import ensure_central
from src.pic.domain.errors import ForbiddenError, NotFoundError


class DeleteTurmaUseCase:
    def __init__(self, repository: ITurmaRepository):
        self._repository = repository

    async def execute(self, permissions, turma_id: int) -> None:
        ensure_central(permissions)
        turma = await self._repository.get(turma_id)
        if turma is None:
            raise NotFoundError("Turma não encontrada")
        # Regra de negócio: só quem criou a turma pode excluí-la (sem exceção
        # nem para super admin — o dono do recorte é o único autorizado).
        if turma.created_by != permissions.cpf:
            raise ForbiddenError("Apenas quem criou a turma pode excluí-la")
        deleted = await self._repository.soft_delete(turma_id)
        if not deleted:
            raise NotFoundError("Turma não encontrada")
