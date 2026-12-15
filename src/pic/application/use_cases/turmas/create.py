from src.pic.application.ports.turma_repository import ITurmaRepository
from src.pic.application.use_cases.get_filter_options import GetFilterOptionsUseCase
from src.pic.application.use_cases.turmas.validation import (
    ensure_central,
    validar_regioes_por_id,
    validate_camada,
    validate_cohortes,
    validate_grupos_status,
    validate_nome,
    validate_regioes,
)
from src.pic.domain.errors import ConflictError
from src.pic.domain.models.turma import TurmaAcompanhamento, TurmaCreateRequest


class CreateTurmaUseCase:
    def __init__(
        self,
        repository: ITurmaRepository,
        filter_options: GetFilterOptionsUseCase,
    ):
        self._repository = repository
        self._filter_options = filter_options

    async def execute(
        self,
        permissions,
        request: TurmaCreateRequest,
        user_token: str | None = None,
    ) -> TurmaAcompanhamento:
        ensure_central(permissions)
        nome = validate_nome(request.nome)
        camada = validate_camada(request.camada)
        validate_regioes(request.regioes)
        validate_grupos_status(request.grupos, request.status)
        # Valida ids contra a geometria e regrava o nome a partir dela.
        regioes = validar_regioes_por_id(camada, request.regioes)
        await validate_cohortes(
            request.cohortes,
            self._filter_options,
            permissions,
            user_token,
        )
        if await self._repository.exists_nome(nome):
            raise ConflictError("Já existe uma turma com esse nome")
        return await self._repository.create(
            nome=nome,
            camada=camada,
            regioes=regioes,
            grupos=request.grupos,
            status=request.status,
            cohortes=request.cohortes,
            created_by=permissions.cpf,
        )
