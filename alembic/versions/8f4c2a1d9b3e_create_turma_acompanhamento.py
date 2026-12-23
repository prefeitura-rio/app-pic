"""create turma_acompanhamento

Revision ID: 8f4c2a1d9b3e
Revises: 7c1d9e4b2a10
Create Date: 2026-12-14 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from src.config import env

revision: str = "8f4c2a1d9b3e"
down_revision: str | Sequence[str] | None = "7c1d9e4b2a10"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = env.APP_PIC_PG_SCHEMA


def upgrade() -> None:
    """Cria a tabela local de turmas (write of record, sem data-proxy).

    O schema é explícito porque o DDL do Alembic ignora `schema_translate_map`.
    """
    op.create_table(
        "turma_acompanhamento",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("nome", sa.String(120), nullable=False),
        sa.Column("camada", sa.String(10), nullable=False, server_default="bairro"),
        # Obrigatório (>= 1 região): [{"id", "nome"}]. `id` é a chave.
        sa.Column("regioes", postgresql.JSONB(), nullable=False),
        sa.Column(
            "grupos", postgresql.ARRAY(sa.String()), nullable=False, server_default="{}"
        ),
        sa.Column(
            "status", postgresql.ARRAY(sa.String()), nullable=False, server_default="{}"
        ),
        sa.Column(
            "cohortes", postgresql.ARRAY(sa.String()), nullable=False, server_default="{}"
        ),
        sa.Column("created_by", sa.String(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("updated_by", sa.String(), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["created_by"], [f"{SCHEMA}.users.cpf"]),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "camada IN ('bairro','ra','cas','cre','ap')", name="ck_turma_camada"
        ),
        sa.CheckConstraint(
            "status::text[] <@ ARRAY['Ativo','Inativo']::text[]",
            name="ck_turma_status",
        ),
        sa.CheckConstraint(
            "grupos::text[] <@ ARRAY['Criança','Gestante','Puérpera']::text[]",
            name="ck_turma_grupos",
        ),
        sa.CheckConstraint(
            "jsonb_array_length(regioes) > 0",
            name="ck_turma_regioes_obrigatorias",
        ),
        schema=SCHEMA,
    )
    op.create_index(
        "uq_turma_nome",
        "turma_acompanhamento",
        [sa.text("lower(nome)")],
        unique=True,
        schema=SCHEMA,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_turma_vivas",
        "turma_acompanhamento",
        ["created_at"],
        schema=SCHEMA,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_turma_vivas", table_name="turma_acompanhamento", schema=SCHEMA)
    op.drop_index("uq_turma_nome", table_name="turma_acompanhamento", schema=SCHEMA)
    op.drop_table("turma_acompanhamento", schema=SCHEMA)
