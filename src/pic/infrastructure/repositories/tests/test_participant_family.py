"""Tests for `participant_family.classify_group`."""

import pytest

from src.pic.infrastructure.repositories.helpers.participant_family import (
    classify_group,
)


@pytest.mark.parametrize(
    ("grupo", "esperado"),
    [
        (None, None),
        ("", None),
        ("Adulto", None),
        ("Criança", "crianca"),
        ("CRIANÇA BF", "crianca"),
        ("criancas com bolsa familia", "crianca"),
        ("Gestante", "gestante"),
        ("gestante bf", "gestante"),
        ("Grávidas com Bolsa Família", "gestante"),
        ("PUÉRPERA", "puerpera"),
        ("puerpera bf", "puerpera"),
        ("Puérperas sem bolsa família", "puerpera"),
    ],
)
def test_classify_group(grupo, esperado):
    assert classify_group(grupo) == esperado
