"""API de turmas de acompanhamento (``/api/v2/monitoring/turmas``).

CRUD local (Postgres da aplicação), gate de usuário central (403). A criação
valida as regiões por id contra a geometria estática (offline) e o período
contra o vocabulário de safras (única dependência do data-proxy).
"""

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Security
from fastapi.security import HTTPAuthorizationCredentials

from src.core.security.jwt import CurrentUserPermissionsV2, security, verify_jwt
from src.pic.application.use_cases.turmas import (
    CreateTurmaUseCase,
    DeleteTurmaUseCase,
    ListTurmasUseCase,
)
from src.pic.application.use_cases.turmas.validation import TurmaValidationError
from src.pic.domain.errors import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ValidationError,
)
from src.pic.infrastructure.postgrest_client.errors import PostgrestError
from src.pic.presentation.di import (
    get_create_turma_use_case,
    get_delete_turma_use_case,
    get_list_turmas_use_case,
)
from src.pic.presentation.v2._helpers import data_proxy_user_token, log_postgrest_error
from src.pic.presentation.v2.turmas_schemas import (
    TurmaAcompanhamento,
    TurmaCreateRequest,
    TurmaListResponse,
)

router = APIRouter(dependencies=[Depends(verify_jwt)], tags=["Turmas V2"])


@router.get("/monitoring/turmas", response_model=TurmaListResponse)
async def list_turmas(
    permissions: CurrentUserPermissionsV2,
    use_case: ListTurmasUseCase = Depends(get_list_turmas_use_case),
):
    try:
        turmas = await use_case.execute(permissions)
    except ForbiddenError as e:
        raise HTTPException(status_code=403, detail=str(e)) from e
    return TurmaListResponse(turmas=turmas)


@router.post(
    "/monitoring/turmas",
    response_model=TurmaAcompanhamento,
    status_code=201,
)
async def create_turma(
    request: TurmaCreateRequest,
    permissions: CurrentUserPermissionsV2,
    credentials: HTTPAuthorizationCredentials = Security(security),
    data_proxy_token: str | None = Header(None, alias="X-Access-Token"),
    use_case: CreateTurmaUseCase = Depends(get_create_turma_use_case),
):
    try:
        return await use_case.execute(
            permissions,
            request,
            user_token=data_proxy_user_token(data_proxy_token, credentials.credentials),
        )
    except ForbiddenError as e:
        raise HTTPException(status_code=403, detail=str(e)) from e
    except TurmaValidationError as e:
        raise HTTPException(status_code=422, detail=e.fields) from e
    except ValidationError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except ConflictError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e
    except PostgrestError as e:
        log_postgrest_error(e)
        raise HTTPException(status_code=502, detail=str(e)) from e


@router.delete("/monitoring/turmas/{turma_id}", status_code=204)
async def delete_turma(
    permissions: CurrentUserPermissionsV2,
    turma_id: int = Path(...),
    use_case: DeleteTurmaUseCase = Depends(get_delete_turma_use_case),
):
    try:
        await use_case.execute(permissions, turma_id)
    except ForbiddenError as e:
        raise HTTPException(status_code=403, detail=str(e)) from e
    except NotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
