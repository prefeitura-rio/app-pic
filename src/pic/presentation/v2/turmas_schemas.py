"""Models de request/response da API de turmas (re-export do domínio)."""

from src.pic.domain.models.turma import (
    RegiaoTurma,
    TurmaAcompanhamento,
    TurmaCreateRequest,
    TurmaListResponse,
)

__all__ = [
    "RegiaoTurma",
    "TurmaAcompanhamento",
    "TurmaCreateRequest",
    "TurmaListResponse",
]
