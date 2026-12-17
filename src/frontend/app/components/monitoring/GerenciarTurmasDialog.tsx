"use client";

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
import { dataBrasileira, mesAno } from "@/app/components/monitoring/format";
import { MapaSvgDefs } from "@/app/components/monitoring/MapaSvgDefs";
import { CAMADA_ROTULO } from "@/app/components/monitoring/turma-preset";
import { TurmaMiniMapa } from "@/app/components/monitoring/TurmaMiniMapa";
import { useTurmaGeometrias } from "@/app/components/monitoring/useTurmaGeometrias";
import type { TurmaAcompanhamento } from "@/app/types";

interface GerenciarTurmasDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	turmas: TurmaAcompanhamento[];
	deletingId?: number | null;
	/** CPF do usuário atual — só o criador da turma pode excluí-la. */
	currentUserCpf?: string;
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
	currentUserCpf,
	onExcluir,
}: GerenciarTurmasDialogProps) {
	// Geometrias por camada distinta (máx. 5) para os mini-mapas do "Recorte".
	// Uma query por camada, só enquanto o modal está aberto, com cache longo.
	const { featuresPorCamada, erroPorCamada } = useTurmaGeometrias(turmas, open);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-5xl">
				<MapaSvgDefs featuresPorCamada={featuresPorCamada} />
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
									<th className="sticky top-0 z-10 bg-muted px-3 py-2 text-left font-semibold shadow-[0_1px_0_var(--border)]">
										Recorte
									</th>
									<th className="sticky top-0 z-10 bg-muted px-3 py-2 text-left font-semibold shadow-[0_1px_0_var(--border)]">
										Turma
									</th>
									<th className="sticky top-0 z-10 bg-muted px-3 py-2 text-left font-semibold shadow-[0_1px_0_var(--border)]">
										Critérios
									</th>
									<th className="sticky top-0 z-10 bg-muted px-3 py-2 text-left font-semibold shadow-[0_1px_0_var(--border)]">
										Criada por
									</th>
									<th className="sticky top-0 z-10 bg-muted px-3 py-2 text-left font-semibold shadow-[0_1px_0_var(--border)]">
										Data
									</th>
									<th className="sticky top-0 z-10 bg-muted px-3 py-2 text-right font-semibold shadow-[0_1px_0_var(--border)]">
										Ações
									</th>
								</tr>
							</thead>
							<tbody>
								{turmas.map((turma) => (
									<tr key={turma.id} className="border-t">
										<td className="px-3 py-3 align-middle">
											<TurmaMiniMapa
												camada={turma.camada}
												features={featuresPorCamada.get(turma.camada) ?? []}
												selecionadas={turma.regioes.map((r) => r.id)}
												carregando={
													!featuresPorCamada.has(turma.camada) &&
													!erroPorCamada.has(turma.camada)
												}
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
											{turma.created_by === currentUserCpf ? (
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
											) : (
												<Button
													variant="outline"
													size="sm"
													className="text-destructive"
													disabled
													title="Apenas quem criou a turma pode excluí-la"
													aria-label={`Excluir turma ${turma.nome} (somente o criador)`}
												>
													<Trash2 className="mr-1 h-4 w-4" />
													Excluir
												</Button>
											)}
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
