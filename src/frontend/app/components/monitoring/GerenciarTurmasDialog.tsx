"use client";

import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@/app/components/ui/alert-dialog";
import { Button } from "@/app/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/app/components/ui/dialog";
import { Separator } from "@/app/components/ui/separator";
import { apiService } from "@/app/services/api";
import { dataBrasileira, mesAno } from "@/app/components/monitoring/format";
import { CAMADA_ROTULO } from "@/app/components/monitoring/turma-preset";
import { TurmaMiniMapa } from "@/app/components/monitoring/TurmaMiniMapa";
import type {
	CamadaTerritorial,
	RegiaoRegularidadeFeature,
	TurmaAcompanhamento,
} from "@/app/types";

interface GerenciarTurmasDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	turmas: TurmaAcompanhamento[];
	deletingId?: number | null;
	onExcluir: (turma: TurmaAcompanhamento) => void;
}

const GRUPOS_LABELS: Record<string, string> = {
	Criança: "Crianças",
	Gestante: "Grávidas",
	Puérpera: "Puérperas",
};

/** "Bairros (2), Crianças, 01/2026" — mesmo padrão dos cards de turma. */
function resumo(turma: TurmaAcompanhamento): string {
	const grupos =
		turma.grupos.length === 0
			? "Todos"
			: turma.grupos.map((g) => GRUPOS_LABELS[g] ?? g).join(", ");
	const inicio = mesAno(turma.cohortes[0]);
	const fim = mesAno(turma.cohortes[turma.cohortes.length - 1]);
	const periodo =
		inicio && fim ? (inicio === fim ? inicio : `${inicio} - ${fim}`) : "Todos";
	return `${CAMADA_ROTULO[turma.camada]} (${turma.regioes.length}), ${grupos}, ${periodo}`;
}

export function GerenciarTurmasDialog({
	open,
	onOpenChange,
	turmas,
	deletingId,
	onExcluir,
}: GerenciarTurmasDialogProps) {
	// Geometrias por camada distinta (máx. 5) para os mini-mapas do "Recorte".
	// Uma query por camada, só enquanto o modal está aberto, com cache longo.
	const camadas = useMemo(
		() => Array.from(new Set(turmas.map((t) => t.camada))),
		[turmas],
	);

	const geometrias = useQueries({
		queries: camadas.map((camada) => ({
			queryKey: ["turmaMiniMapa", camada],
			queryFn: ({ signal }: { signal: AbortSignal }) =>
				apiService.getRegularidadePorCamada(camada, {}, false, signal),
			enabled: open,
			staleTime: 30 * 60 * 1000,
		})),
	});

	const featuresPorCamada = useMemo(() => {
		const mapa = new Map<CamadaTerritorial, RegiaoRegularidadeFeature[]>();
		camadas.forEach((camada, index) => {
			const query = geometrias[index];
			if (query?.data) {
				mapa.set(camada, query.data.features ?? []);
			}
		});
		return mapa;
	}, [camadas, geometrias]);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-5xl">
				<DialogHeader>
					<DialogTitle>Gerenciar turmas de acompanhamento</DialogTitle>
					<DialogDescription>
						Exclua turmas de acompanhamento criadas anteriormente.
					</DialogDescription>
				</DialogHeader>

				<Separator />

				{turmas.length === 0 ? (
					<p className="py-8 text-center text-sm text-muted-foreground">
						Nenhuma turma foi criada até o momento
					</p>
				) : (
					<div className="max-h-[60vh] overflow-auto rounded-md border">
						<table className="w-full min-w-[760px] border-collapse text-sm">
							<thead>
								<tr className="text-xs text-muted-foreground">
									<th className="sticky top-0 bg-muted px-3 py-2 text-left font-semibold">
										Recorte
									</th>
									<th className="sticky top-0 bg-muted px-3 py-2 text-left font-semibold">
										Turma
									</th>
									<th className="sticky top-0 bg-muted px-3 py-2 text-left font-semibold">
										Critérios
									</th>
									<th className="sticky top-0 bg-muted px-3 py-2 text-left font-semibold">
										Criada por
									</th>
									<th className="sticky top-0 bg-muted px-3 py-2 text-left font-semibold">
										Data
									</th>
									<th className="sticky top-0 bg-muted px-3 py-2 text-right font-semibold">
										Ações
									</th>
								</tr>
							</thead>
							<tbody>
								{turmas.map((turma) => (
									<tr key={turma.id} className="border-t">
										<td className="px-3 py-3 align-middle">
											<TurmaMiniMapa
												features={featuresPorCamada.get(turma.camada) ?? []}
												selecionadas={turma.regioes.map((r) => r.id)}
												carregando={!featuresPorCamada.has(turma.camada)}
											/>
										</td>
										<td className="px-3 py-3 align-middle font-semibold">
											{turma.nome}
										</td>
										<td className="px-3 py-3 align-middle text-muted-foreground">
											{resumo(turma)}
										</td>
										<td className="px-3 py-3 align-middle">
											{turma.created_by_nome ?? "—"}
										</td>
										<td className="px-3 py-3 align-middle">
											{dataBrasileira(turma.created_at)}
										</td>
										<td className="px-3 py-3 text-right align-middle">
											<AlertDialog>
												<AlertDialogTrigger asChild>
													<Button
														variant="outline"
														size="sm"
														className="text-destructive"
														aria-label={`Excluir turma ${turma.nome}`}
													>
														<Trash2 className="mr-1 h-4 w-4" />
														Excluir
													</Button>
												</AlertDialogTrigger>
												<AlertDialogContent>
													<AlertDialogHeader>
														<AlertDialogTitle>Excluir turma?</AlertDialogTitle>
														<AlertDialogDescription>
															A turma &quot;{turma.nome}&quot; será
															excluída. Essa ação não pode ser desfeita.
														</AlertDialogDescription>
													</AlertDialogHeader>
													<AlertDialogFooter>
														<AlertDialogCancel>Cancelar</AlertDialogCancel>
														<AlertDialogAction
															disabled={deletingId === turma.id}
															onClick={() => onExcluir(turma)}
														>
															{deletingId === turma.id && (
																<Loader2 className="mr-1 h-4 w-4 animate-spin" />
															)}
															Excluir
														</AlertDialogAction>
													</AlertDialogFooter>
												</AlertDialogContent>
											</AlertDialog>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}

				<Separator />

				<DialogFooter>
					<Button variant="outline" onClick={() => onOpenChange(false)}>
						Fechar
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
