"use client";

import { useMemo } from "react";
import {
	bboxComAspecto,
	COR_SELECAO,
	COR_SELECAO_STROKE,
	construirMapaSvg,
} from "@/app/components/monitoring/mapa-svg";
import { turmaMapaBaseId } from "@/app/components/monitoring/MapaSvgDefs";
import type { RegiaoRegularidadeFeature } from "@/app/types";

const WIDTH = 120;
const HEIGHT = 78;

interface TurmaMiniMapaProps {
	camada: string;
	features: RegiaoRegularidadeFeature[];
	selecionadas: string[];
	carregando: boolean;
}

/**
 * Mini-mapa estático do recorte da turma (coluna "Recorte" do Gerenciar turmas),
 * renderizado como SVG puro — sem WebGL/canvas, para não exaurir os contextos
 * WebGL do navegador. O mapa base vem de um `<defs>` compartilhado.
 */
export function TurmaMiniMapa({
	camada,
	features,
	selecionadas,
	carregando,
}: TurmaMiniMapaProps) {
	const mapa = useMemo(
		() => (features.length > 0 ? construirMapaSvg(features) : null),
		[features],
	);

	if (carregando) {
		return <div className="h-[78px] w-[120px] animate-pulse rounded-md bg-muted" />;
	}

	if (!mapa || !mapa.extent) {
		return (
			<div className="flex h-[78px] w-[120px] items-center justify-center rounded-md bg-muted text-[10px] text-muted-foreground">
				—
			</div>
		);
	}

	const selecaoPaths: string[] = [];
	for (const key of selecionadas) {
		const regiao = mapa.porRegiao.get(key);
		if (regiao) {
			selecaoPaths.push(regiao.path);
		}
	}

	const view = bboxComAspecto(mapa.extent, WIDTH / HEIGHT, 0.05);
	const vw = view.maxX - view.minX;
	const vh = view.maxY - view.minY;

	return (
		<div className="relative h-[78px] w-[120px] shrink-0 overflow-hidden rounded-md bg-muted">
			<svg
				viewBox={`${view.minX} ${view.minY} ${vw} ${vh}`}
				preserveAspectRatio="xMidYMid meet"
				className="h-full w-full"
				role="img"
				aria-label="Mini-mapa do recorte"
			>
				<use href={`#${turmaMapaBaseId(camada)}`} />
				{selecaoPaths.length > 0 && (
					<path
						d={selecaoPaths.join(" ")}
						style={{ fill: COR_SELECAO, stroke: COR_SELECAO_STROKE }}
						strokeWidth={0.5}
						vectorEffect="non-scaling-stroke"
						fillRule="evenodd"
					/>
				)}
			</svg>
		</div>
	);
}
