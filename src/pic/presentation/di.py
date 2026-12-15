import asyncio

from src.pic.application.ports.admin_repository import IAdminRepository
from src.pic.application.ports.atualizacoes_repository import (
    IAtualizacoesRepository,
)
from src.pic.application.ports.busca_ativa_repository import (
    BuscaAtivaRepository,
)
from src.pic.application.ports.dashboard_repository import IDashboardRepository
from src.pic.application.ports.debug_repository import IDebugRepository
from src.pic.application.ports.disparos_repository import (
    DisparosRepository,
)
from src.pic.application.ports.geospatial_repository import IGeospatialRepository
from src.pic.application.ports.monitoring_repository import IMonitoringRepository
from src.pic.application.ports.participant_repository import (
    ParticipantRepository,
)
from src.pic.application.ports.turma_repository import ITurmaRepository
from src.pic.application.use_cases.admin.batch import (
    BatchImportUsersUseCase,
    BatchUpdatePermissionsUseCase,
)
from src.pic.application.use_cases.admin.read import (
    GetAvailableUnitIdsUseCase,
    GetCurrentUserUseCase,
)
from src.pic.application.use_cases.admin.write import (
    DeleteUserUseCase,
    ListUsersUseCase,
    UpsertUserUseCase,
)
from src.pic.application.use_cases.export_busca_ativa import (
    ExportBuscaAtivaUseCase,
)
from src.pic.application.use_cases.export_participants import ExportParticipantsUseCase
from src.pic.application.use_cases.get_acordo_resultados import (
    GetAcordoResultadosUseCase,
)
from src.pic.application.use_cases.get_atualizacoes_regionais import (
    GetAtualizacoesRegionaisUseCase,
)
from src.pic.application.use_cases.get_busca_ativa import (
    GetBuscaAtivaEventsUseCase,
)
from src.pic.application.use_cases.get_dashboard import GetDashboardUseCase
from src.pic.application.use_cases.get_debug_participant import (
    GetDebugParticipantUseCase,
)
from src.pic.application.use_cases.get_detalhes_regiao import (
    GetDetalhesRegiaoUseCase,
)
from src.pic.application.use_cases.get_filter_options import (
    GetFilterOptionsUseCase,
)
from src.pic.application.use_cases.get_geospatial_filter_options import (
    GetGeospatialFilterOptionsUseCase,
)
from src.pic.application.use_cases.get_geospatial_filter_vocabulary import (
    GetGeospatialFilterVocabularyUseCase,
)
from src.pic.application.use_cases.get_geospatial_layers import (
    GetGeospatialLayersUseCase,
)
from src.pic.application.use_cases.get_monitoring import (
    GetMonitoringProtocolSeriesUseCase,
)
from src.pic.application.use_cases.get_participant_detail import (
    GetParticipantDetailUseCase,
)
from src.pic.application.use_cases.get_protocolos import GetProtocolosUseCase
from src.pic.application.use_cases.get_regularidade_por_camada import (
    GetRegularidadePorCamadaUseCase,
)
from src.pic.application.use_cases.list_participants import ListParticipantsUseCase
from src.pic.application.use_cases.turmas import (
    CreateTurmaUseCase,
    DeleteTurmaUseCase,
    ListTurmasUseCase,
)
from src.pic.infrastructure.export.file_parser import UserImportFileParser
from src.pic.infrastructure.postgrest_client.client import get_postgrest_client
from src.pic.infrastructure.redis_client import get_redis_client
from src.pic.infrastructure.repositories.bigquery_debug import (
    BigQueryDebugRepository,
)
from src.pic.infrastructure.repositories.busca_ativa_repository import (
    PostgrestBuscaAtivaRepository,
)
from src.pic.infrastructure.repositories.disparos_repository import (
    PostgrestDisparosRepository,
)
from src.pic.infrastructure.repositories.hybrid_admin import (
    HybridAdminRepository,
)
from src.pic.infrastructure.repositories.postgrest_acordo_resultados_repository import (
    PostgrestAcordoResultadosRepository,
)
from src.pic.infrastructure.repositories.postgrest_atualizacoes_repository import (
    PostgrestAtualizacoesRepository,
)
from src.pic.infrastructure.repositories.postgrest_dashboard_repository import (
    PostgrestDashboardRepository,
)
from src.pic.infrastructure.repositories.postgrest_geospatial_repository import (
    PostgrestGeospatialRepository,
)
from src.pic.infrastructure.repositories.postgrest_monitoring_repository import (
    PostgrestMonitoringRepository,
)
from src.pic.infrastructure.repositories.postgrest_participant_repository import (
    PostgrestParticipantRepository,
)
from src.pic.infrastructure.repositories.turma_repository import TurmaRepository


async def get_participant_read_repo() -> ParticipantRepository:
    """PostgREST-backed repo for participant reads (list/detail/options/CSV export).

    Redis is used to cache the participant list per user (cpf); when Redis is
    unavailable the repository still works without caching.
    """
    postgrest_client, redis_client = await asyncio.gather(
        get_postgrest_client(),
        get_redis_client(),
    )
    return PostgrestParticipantRepository(postgrest_client, redis_client=redis_client)


async def get_dashboard_repo() -> IDashboardRepository:
    """PostgREST-backed dashboard repository (V2 hexagonal).

    Both the PostgREST and Redis clients are lazy singletons; the first call
    creates them, subsequent calls reuse the same instance.  If Redis is
    unavailable (URL missing, connection error) ``get_redis_client`` returns
    ``None`` and caching is silently disabled — the request still succeeds.
    """
    postgrest_client, redis_client = await asyncio.gather(
        get_postgrest_client(),
        get_redis_client(),
    )
    return PostgrestDashboardRepository(postgrest_client, redis_client=redis_client)


async def get_admin_repo() -> IAdminRepository:
    """Postgres-backed admin repository, hybridized with the data-proxy.

    The PostgREST/Redis clients feed the unit catalog (id -> nome) used to
    resolve display names; user writes still go to the local Postgres pair
    (`users`/`policy`). Redis caches the catalog per user+unit type.
    """
    postgrest_client, redis_client = await asyncio.gather(
        get_postgrest_client(),
        get_redis_client(),
    )
    return HybridAdminRepository(postgrest_client, redis_client=redis_client)


async def get_geospatial_repo() -> IGeospatialRepository:
    """PostgREST-backed geospatial repository.

    Uses rolling-window concurrent fetches to overcome the 1000-row
    PostgREST cap (the table has 4470+ rows).  Redis caches the compiled
    result keyed by active filters only (no user dimension — no RLS).
    """
    postgrest_client, redis_client = await asyncio.gather(
        get_postgrest_client(),
        get_redis_client(),
    )
    return PostgrestGeospatialRepository(postgrest_client, redis_client=redis_client)


def get_debug_repo() -> IDebugRepository:
    return BigQueryDebugRepository()


async def get_list_participants_use_case() -> ListParticipantsUseCase:
    """List use case: participant list (busca ativa flag comes from the wide row)."""
    participant_repo = await get_participant_read_repo()
    return ListParticipantsUseCase(repository=participant_repo)


async def get_participant_detail_use_case() -> GetParticipantDetailUseCase:
    """Detail use case: participant reads + disparos + busca ativa reads.

    All repositories share the same PostgREST client singleton; the use case
    runs the three fetches concurrently (`asyncio.gather`).
    """
    participant_repo, disparos_repo, busca_ativa_repo = await asyncio.gather(
        get_participant_read_repo(),
        get_disparos_repo(),
        get_busca_ativa_repo(),
    )
    return GetParticipantDetailUseCase(
        repository=participant_repo,
        disparos_repository=disparos_repo,
        busca_ativa_repository=busca_ativa_repo,
    )


async def get_disparos_repo() -> DisparosRepository:
    """PostgREST-backed disparos repository (WhatsApp HSM per participant)."""
    postgrest_client = await get_postgrest_client()
    return PostgrestDisparosRepository(postgrest_client)


async def get_busca_ativa_repo() -> BuscaAtivaRepository:
    """PostgREST-backed busca ativa repository (events per participant)."""
    postgrest_client = await get_postgrest_client()
    return PostgrestBuscaAtivaRepository(postgrest_client)


async def get_busca_ativa_use_case() -> GetBuscaAtivaEventsUseCase:
    """Paginated busca ativa use case (participant detail "carregar mais")."""
    return GetBuscaAtivaEventsUseCase(repository=await get_busca_ativa_repo())


async def get_filter_options_use_case() -> GetFilterOptionsUseCase:
    return GetFilterOptionsUseCase(repository=await get_participant_read_repo())


async def get_dashboard_use_case() -> GetDashboardUseCase:
    return GetDashboardUseCase(repository=await get_dashboard_repo())


async def get_acordo_resultados_repo() -> PostgrestAcordoResultadosRepository:
    """PostgREST-backed Acordo de Resultados repository (V2 hexagonal).

    Reuses the dashboard's pre-aggregated tables with a fixed cohort cutoff.
    Same PostgREST/Redis lazy singletons; caching degrades gracefully when
    Redis is unavailable.
    """
    postgrest_client, redis_client = await asyncio.gather(
        get_postgrest_client(),
        get_redis_client(),
    )
    return PostgrestAcordoResultadosRepository(
        postgrest_client, redis_client=redis_client
    )


async def get_acordo_resultados_use_case() -> GetAcordoResultadosUseCase:
    return GetAcordoResultadosUseCase(repository=await get_acordo_resultados_repo())


async def get_export_participants_use_case() -> ExportParticipantsUseCase:
    return ExportParticipantsUseCase(repository=await get_participant_read_repo())


async def get_export_busca_ativa_use_case() -> ExportBuscaAtivaUseCase:
    """Busca ativa event export: participant identity (wide) + events (busca ativa)."""
    participant_repo, busca_ativa_repo = await asyncio.gather(
        get_participant_read_repo(),
        get_busca_ativa_repo(),
    )
    return ExportBuscaAtivaUseCase(
        participant_repository=participant_repo,
        busca_ativa_repository=busca_ativa_repo,
    )


async def get_geospatial_layers_use_case() -> GetGeospatialLayersUseCase:
    return GetGeospatialLayersUseCase(repository=await get_geospatial_repo())


async def get_geospatial_filter_vocabulary_use_case() -> (
    GetGeospatialFilterVocabularyUseCase
):
    return GetGeospatialFilterVocabularyUseCase(repository=await get_geospatial_repo())


async def get_geospatial_filter_options_use_case() -> GetGeospatialFilterOptionsUseCase:
    return GetGeospatialFilterOptionsUseCase(repository=await get_geospatial_repo())


async def get_regularidade_por_camada_use_case() -> GetRegularidadePorCamadaUseCase:
    return GetRegularidadePorCamadaUseCase(repository=await get_geospatial_repo())


async def get_protocolos_use_case() -> GetProtocolosUseCase:
    return GetProtocolosUseCase(repository=await get_geospatial_repo())


async def get_detalhes_regiao_use_case() -> GetDetalhesRegiaoUseCase:
    return GetDetalhesRegiaoUseCase(repository=await get_geospatial_repo())


async def get_monitoring_repo() -> IMonitoringRepository:
    """Repositório do Acompanhamento semanal (PostgREST + Redis lazy)."""
    postgrest_client, redis_client = await asyncio.gather(
        get_postgrest_client(),
        get_redis_client(),
    )
    return PostgrestMonitoringRepository(postgrest_client, redis_client=redis_client)


async def get_atualizacoes_repo() -> IAtualizacoesRepository:
    """Repositório do Painel de Atualizações (PostgREST + Redis lazy).

    Cache por usuário (TTL 15 min): a resposta varia pela RLS do token.
    """
    postgrest_client, redis_client = await asyncio.gather(
        get_postgrest_client(),
        get_redis_client(),
    )
    return PostgrestAtualizacoesRepository(postgrest_client, redis_client=redis_client)


async def get_atualizacoes_regionais_use_case() -> GetAtualizacoesRegionaisUseCase:
    return GetAtualizacoesRegionaisUseCase(
        repository=await get_atualizacoes_repo(),
        geo_repository=await get_geospatial_repo(),
    )


async def get_monitoring_protocol_series_use_case() -> (
    GetMonitoringProtocolSeriesUseCase
):
    return GetMonitoringProtocolSeriesUseCase(
        repository=await get_monitoring_repo(),
        geo_repository=await get_geospatial_repo(),
    )


def get_debug_participant_use_case() -> GetDebugParticipantUseCase:
    return GetDebugParticipantUseCase(repository=get_debug_repo())


async def get_current_user_use_case() -> GetCurrentUserUseCase:
    return GetCurrentUserUseCase(repository=await get_admin_repo())


async def get_available_unit_ids_use_case() -> GetAvailableUnitIdsUseCase:
    return GetAvailableUnitIdsUseCase(repository=await get_admin_repo())


async def get_list_users_use_case() -> ListUsersUseCase:
    return ListUsersUseCase(repository=await get_admin_repo())


async def get_upsert_user_use_case() -> UpsertUserUseCase:
    return UpsertUserUseCase(repository=await get_admin_repo())


async def get_delete_user_use_case() -> DeleteUserUseCase:
    return DeleteUserUseCase(repository=await get_admin_repo())


async def get_batch_import_users_use_case() -> BatchImportUsersUseCase:
    return BatchImportUsersUseCase(
        repository=await get_admin_repo(),
        parser=UserImportFileParser(),
    )


async def get_batch_update_permissions_use_case() -> BatchUpdatePermissionsUseCase:
    return BatchUpdatePermissionsUseCase(repository=await get_admin_repo())


def get_turma_repo() -> ITurmaRepository:
    """Repositório local das turmas (Postgres da aplicação, sem data-proxy)."""
    return TurmaRepository()


async def get_list_turmas_use_case() -> ListTurmasUseCase:
    return ListTurmasUseCase(repository=get_turma_repo())


async def get_create_turma_use_case() -> CreateTurmaUseCase:
    return CreateTurmaUseCase(
        repository=get_turma_repo(),
        filter_options=await get_filter_options_use_case(),
    )


async def get_delete_turma_use_case() -> DeleteTurmaUseCase:
    return DeleteTurmaUseCase(repository=get_turma_repo())
