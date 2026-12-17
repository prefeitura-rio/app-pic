"use client";

import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { apiService } from "@/app/services/api";
import type {
	CamadaTerritorial,
	RegiaoRegularidadeFeature,
	TurmaAcompanhamento,
} from "@/app/types";

/**
 * Geometrias por camada distinta (máx. 5) para os mini-mapas em SVG dos cards
 * e da tabela "Gerenciar turmas". Uma query por camada, com cache longo; o
 * TanStack Query deduplica por chave, então cards e modal compartilham o mesmo
 * fetch/cache.
 */
export function useTurmaGeometrias(
	turmas: TurmaAcompanhamento[],
	enabled: boolean,
) {
	const camadas = useMemo(
		() => Array.from(new Set(turmas.map((t) => t.camada))),
		[turmas],
	);

	const queries = useQueries({
		queries: camadas.map((camada) => ({
			queryKey: ["turmaMiniMapa", camada] as const,
			queryFn: ({ signal }: { signal: AbortSignal }) =>
				apiService.getRegularidadePorCamada(camada, {}, false, signal),
			enabled,
			staleTime: 30 * 60 * 1000,
		})),
	});

	const featuresPorCamada = useMemo(() => {
		const mapa = new Map<CamadaTerritorial, RegiaoRegularidadeFeature[]>();
		camadas.forEach((camada, index) => {
			const query = queries[index];
			if (query?.data) {
				mapa.set(camada, query.data.features ?? []);
			}
		});
		return mapa;
	}, [camadas, queries]);

	// Camadas cuja query falhou (para mostrar placeholder em vez de skeleton).
	const erroPorCamada = useMemo(() => {
		const erros = new Set<CamadaTerritorial>();
		camadas.forEach((camada, index) => {
			if (queries[index]?.isError) {
				erros.add(camada);
			}
		});
		return erros;
	}, [camadas, queries]);

	return { featuresPorCamada, erroPorCamada };
}
