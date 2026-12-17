"use client";

import { useMemo } from "react";
import { Skeleton } from "@/app/components/ui/skeleton";
import {
	bboxComAspecto,
	bboxUniao,
	COR_BASE,
	COR_BASE_STROKE,
	COR_SELECAO,
	COR_SELECAO_STROKE,
	construirMapaSvg,
} from "@/app/components/monitoring/mapa-svg";
import { formatarNumero } from "@/app/components/monitoring/format";
import type { RegiaoRegularidadeFeature } from "@/app/types";

interface TurmaPreviewProps {
	features: RegiaoRegularidadeFeature[];
	selecionadas: string[];
	carregando: boolean;
}

// Proporção aproximada do container (h-60, largura variável na coluna direita).
const ASPECT = 400 / 240;

export function TurmaPreview({
	features,
	selecionadas,
	carregando,
}: TurmaPreviewProps) {
	const selecao = useMemo(() => new Set(selecionadas), [selecionadas]);

	const selecionadasFeatures = useMemo(
		() =>
			features.filter((f) =>
				selecao.has(f.properties.id ?? f.properties.nome ?? ""),
			),
		[features, selecao],
	);

	const totalParticipantes = useMemo(
		() =>
			selecionadasFeatures.reduce(
				(acc, f) => acc + (f.properties.total_participantes ?? 0),
				0,
			),
		[selecionadasFeatures],
	);
	const totalRegulares = useMemo(
		() =>
			selecionadasFeatures.reduce(
				(acc, f) => acc + (f.properties.total_regulares ?? 0),
				0,
			),
		[selecionadasFeatures],
	);
	const percentual =
		totalParticipantes > 0
			? Math.round((totalRegulares / totalParticipantes) * 100)
			: null;

	const semSelecao = selecionadas.length === 0;

	// SVG puro (sem WebGL): prévia enquadrada nas regiões selecionadas.
	const mapa = useMemo(
		() => (features.length > 0 ? construirMapaSvg(features) : null),
		[features],
	);
	const { viewBox, selecaoPaths } = useMemo(() => {
		if (!mapa || semSelecao) {
			return { viewBox: null as string | null, selecaoPaths: [] as string[] };
		}
		const paths: string[] = [];
		const bboxes = [];
		for (const key of selecionadas) {
			const regiao = mapa.porRegiao.get(key);
			if (regiao) {
				paths.push(regiao.path);
				bboxes.push(regiao.bbox);
			}
		}
		const alvo = bboxUniao(bboxes) ?? mapa.extent;
		if (!alvo) {
			return { viewBox: null, selecaoPaths: paths };
		}
		const view = bboxComAspecto(alvo, ASPECT, 0.12);
		return {
			viewBox: `${view.minX} ${view.minY} ${view.maxX - view.minX} ${view.maxY - view.minY}`,
			selecaoPaths: paths,
		};
	}, [mapa, semSelecao, selecionadas]);

	return (
		<div className="space-y-3 rounded-md border p-3">
			<div className="relative h-60 w-full overflow-hidden rounded-md bg-muted">
				{carregando ? (
					<Skeleton className="h-full w-full" />
				) : !semSelecao && mapa && viewBox ? (
					<svg
						viewBox={viewBox}
						preserveAspectRatio="xMidYMid slice"
						className="h-full w-full"
						role="img"
						aria-label="Prévia do mapa"
					>
						<path
							d={mapa.basePath}
							style={{ fill: COR_BASE, stroke: COR_BASE_STROKE }}
							strokeWidth={0.5}
							vectorEffect="non-scaling-stroke"
							fillRule="evenodd"
						/>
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
				) : (
					<div className="flex h-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
						{semSelecao ? (
							<div>
								<p className="font-medium text-foreground">
									Nenhuma região selecionada
								</p>
								<p className="mt-1 text-xs">
									A prévia é atualizada a cada região marcada ou removida.
								</p>
							</div>
						) : (
							<p className="text-xs">
								Prévia indisponível para esta seleção.
							</p>
						)}
					</div>
				)}
			</div>

			<div className="min-h-[120px] space-y-4 text-sm">
				{carregando ? (
					<>
						<div className="space-y-2">
							<Skeleton className="h-9 w-20" />
							<Skeleton className="h-3 w-40" />
						</div>
						<div className="space-y-2">
							<Skeleton className="h-9 w-16" />
							<Skeleton className="h-3 w-36" />
						</div>
					</>
				) : semSelecao ? (
					<p className="text-muted-foreground">
						Selecione regiões para ver os totais da turma.
					</p>
				) : (
					<>
						<div>
							<div className="font-inter text-4xl font-bold leading-none tabular-nums text-foreground">
								{formatarNumero(totalParticipantes)}
							</div>
							<p className="mt-1.5 text-xs text-muted-foreground">
								{totalParticipantes === 1
									? "é o número de participantes desta turma"
									: "são os participantes desta turma"}
							</p>
						</div>
						<div>
							<div className="font-inter text-4xl font-bold leading-none tabular-nums text-foreground">
								{percentual !== null ? `${percentual}%` : "—"}
							</div>
							<p className="mt-1.5 text-xs text-muted-foreground">
								deste total estão regulares
							</p>
						</div>
						{totalParticipantes === 0 && (
							<p className="text-amber-600 dark:text-amber-400">
								Nenhum participante para os filtros atuais
							</p>
						)}
					</>
				)}
			</div>
		</div>
	);
}
