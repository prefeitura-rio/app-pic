from src.pic.application.ports.turma_repository import ITurmaRepository
from src.pic.application.use_cases.turmas.validation import (
    ensure_central,
    resolve_regioes,
)
from src.pic.domain.models.turma import TurmaAcompanhamento


class ListTurmasUseCase:
    def __init__(self, repository: ITurmaRepository):
        self._repository = repository

    async def execute(self, permissions) -> list[TurmaAcompanhamento]:
        ensure_central(permissions)
        turmas = await self._repository.list_turmas()
        resolvidas: list[TurmaAcompanhamento] = []
        for turma in turmas:
            atuais, ausentes = resolve_regioes(turma.camada, turma.regioes)
            resolvidas.append(
                turma.model_copy(
                    update={"regioes": atuais, "regioes_ausentes": ausentes}
                )
            )
        return resolvidas
