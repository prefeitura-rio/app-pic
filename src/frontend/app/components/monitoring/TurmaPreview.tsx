"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import DeckGL from "@deck.gl/react";
import { GeoJsonLayer } from "@deck.gl/layers";
import { WebMercatorViewport } from "@deck.gl/core";
import { Skeleton } from "@/app/components/ui/skeleton";
import { bboxFromFeatures } from "@/app/components/monitoring/turma-preset";
import { formatarNumero } from "@/app/components/monitoring/format";
import type { RegiaoRegularidadeFeature } from "@/app/types";

interface TurmaPreviewProps {
	features: RegiaoRegularidadeFeature[];
	selecionadas: string[];
	carregando: boolean;
}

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

	// Mede o container do mapa para o fitBounds acompanhar a largura real
	// (a coluna é fixa, mas a largura varia conforme o viewport/responsivo).
	const mapRef = useRef<HTMLDivElement>(null);
	const [mapSize, setMapSize] = useState({ width: 360, height: 240 });
	useEffect(() => {
		const el = mapRef.current;
		if (!el) return;
		const update = () => {
			const { width, height } = el.getBoundingClientRect();
			if (width > 0 && height > 0) {
				setMapSize({ width, height });
			}
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(el);
		return () => observer.disconnect();
	}, [carregando]);

	const viewState = useMemo(() => {
		const bb = bboxFromFeatures(features, selecionadas);
		if (!bb) {
			return null;
		}
		const viewport = new WebMercatorViewport({
			width: mapSize.width,
			height: mapSize.height,
		});
		const { longitude, latitude, zoom } = viewport.fitBounds(bb, { padding: 16 });
		return { longitude, latitude, zoom, pitch: 0, bearing: 0 };
	}, [features, selecionadas, mapSize]);

	const semSelecao = selecionadas.length === 0;

	return (
		<div className="space-y-3 rounded-md border p-3">
			<div
				ref={mapRef}
				className="relative h-60 w-full overflow-hidden rounded-md bg-muted"
			>
				{carregando ? (
					<Skeleton className="h-full w-full" />
				) : viewState ? (
					<DeckGL
						viewState={viewState}
						controller={false}
						style={{ width: "100%", height: "100%" }}
						layers={[
							new GeoJsonLayer({
								id: "turma-preview-base",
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
								id: "turma-preview-selecao",
								data: { type: "FeatureCollection", features: selecionadasFeatures },
								filled: true,
								stroked: true,
								getFillColor: [37, 99, 235, 180],
								getLineColor: [29, 78, 216, 255],
								getLineWidth: 1,
								lineWidthUnits: "pixels",
								pickable: false,
							}),
						]}
					/>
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
