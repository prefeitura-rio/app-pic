"use client";

import { useMemo } from "react";
import DeckGL from "@deck.gl/react";
import { GeoJsonLayer } from "@deck.gl/layers";
import { WebMercatorViewport } from "@deck.gl/core";
import {
	bboxFromFeatures,
	regiaoKeyTurma,
} from "@/app/components/monitoring/turma-preset";
import type { RegiaoRegularidadeFeature } from "@/app/types";

const WIDTH = 120;
const HEIGHT = 78;

interface TurmaMiniMapaProps {
	features: RegiaoRegularidadeFeature[];
	selecionadas: string[];
	carregando: boolean;
}

/**
 * Mini-mapa estático do recorte da turma (coluna "Recorte" do Gerenciar turmas):
 * geometria completa da camada em cinza e regiões da turma em azul, enquadradas
 * na extensão da cidade.
 */
export function TurmaMiniMapa({
	features,
	selecionadas,
	carregando,
}: TurmaMiniMapaProps) {
	const selecao = useMemo(() => new Set(selecionadas), [selecionadas]);

	const selecionadasFeatures = useMemo(
		() =>
			features.filter((f) =>
				selecao.has(regiaoKeyTurma(f.properties) ?? ""),
			),
		[features, selecao],
	);

	const viewState = useMemo(() => {
		const keys = features
			.map((f) => regiaoKeyTurma(f.properties))
			.filter((k): k is string => k !== null && k !== "");
		const bb = bboxFromFeatures(features, keys);
		if (!bb) {
			return null;
		}
		const viewport = new WebMercatorViewport({ width: WIDTH, height: HEIGHT });
		const { longitude, latitude, zoom } = viewport.fitBounds(bb, { padding: 4 });
		return { longitude, latitude, zoom, pitch: 0, bearing: 0 };
	}, [features]);

	if (carregando) {
		return (
			<div className="h-[78px] w-[120px] animate-pulse rounded-md bg-muted" />
		);
	}

	if (!viewState || features.length === 0) {
		return (
			<div className="flex h-[78px] w-[120px] items-center justify-center rounded-md bg-muted text-[10px] text-muted-foreground">
				—
			</div>
		);
	}

	return (
		<div className="relative h-[78px] w-[120px] shrink-0 overflow-hidden rounded-md bg-muted">
			<DeckGL
				viewState={viewState}
				controller={false}
				style={{ width: `${WIDTH}px`, height: `${HEIGHT}px` }}
				layers={[
					new GeoJsonLayer({
						id: "turma-mini-base",
						data: { type: "FeatureCollection", features },
						filled: true,
						stroked: true,
						getFillColor: [228, 228, 231, 160],
						getLineColor: [212, 212, 216, 255],
						getLineWidth: 1,
						lineWidthUnits: "pixels",
						pickable: false,
					}),
					new GeoJsonLayer({
						id: "turma-mini-selecao",
						data: { type: "FeatureCollection", features: selecionadasFeatures },
						filled: true,
						stroked: true,
						getFillColor: [0, 89, 178, 230],
						getLineColor: [0, 64, 128, 255],
						getLineWidth: 1,
						lineWidthUnits: "pixels",
						pickable: false,
					}),
				]}
			/>
		</div>
	);
}
