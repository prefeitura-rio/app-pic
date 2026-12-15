"use client";

import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { apiService } from "@/app/services/api";
import {
	LazyFilterMultiSelect,
	useFilterFieldOptions,
} from "@/app/components/LazyFilterSelects";
import { Button } from "@/app/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/app/components/ui/dialog";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs";
import { TurmaPreview } from "@/app/components/monitoring/TurmaPreview";
import type {
	CamadaTerritorial,
	DashboardFilterValues,
	FilterFieldKey,
	RegiaoRegularidadeFeature,
	TurmaAcompanhamento,
	TurmaCreateRequest,
} from "@/app/types";

const CAMADA_SINGULAR: Record<CamadaTerritorial, string> = {
	bairro: "bairro",
	ra: "RA",
	cas: "CAS",
	cre: "CRE",
	ap: "AP",
};

const CAMADA_PLURAL: Record<CamadaTerritorial, string> = {
	bairro: "bairros",
	ra: "RAs",
	cas: "CAS",
	cre: "CRE",
	ap: "APs",
};

const GRUPO_LABELS: Record<string, string> = {
	Criança: "Crianças",
	Gestante: "Grávidas",
	Puérpera: "Puérperas",
};

const STATUS_LABELS: Record<string, string> = {
	Ativo: "Ativos",
	Inativo: "Inativos",
};

function regiaoId(properties: RegiaoRegularidadeFeature["properties"]): string {
	return properties.id ?? properties.nome ?? "";
}

function useDebouncedValue<T>(value: T, delay = 400): T {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setDebounced(value), delay);
		return () => clearTimeout(timer);
	}, [value, delay]);
	return debounced;
}

/**
 * Seletor em badges (toggle) para campos de vocabulário pequeno (grupo/status),
 * no lugar do multiselect. As opções vêm do mesmo lazy `/filters` da busca.
 */
function BadgeSelect({
	field,
	value,
	onChange,
	transformLabel,
	emptyFilters,
}: {
	field: FilterFieldKey;
	value: string[];
	onChange: (value: string[]) => void;
	transformLabel?: (label: string) => string;
	emptyFilters: DashboardFilterValues;
}) {
	const { data } = useFilterFieldOptions(field, emptyFilters, true);
	const options = (data?.options ?? []).filter(
		(o) => o.id && o.id.trim() !== "",
	);

	if (options.length === 0) {
		return null;
	}

	const toggle = (id: string) => {
		onChange(
			value.includes(id) ? value.filter((v) => v !== id) : [...value, id],
		);
	};

	return (
		<div className="flex flex-wrap gap-2">
			{options.map((o) => {
				const ativo = value.includes(o.id);
				return (
					<button
						key={o.id}
						type="button"
						onClick={() => toggle(o.id)}
						className={`rounded-full border px-3 py-1 text-sm transition-colors ${
							ativo
								? "border-primary bg-primary text-primary-foreground"
								: "border-input hover:bg-muted"
						}`}
					>
						{transformLabel ? transformLabel(o.label) : o.label}
					</button>
				);
			})}
		</div>
	);
}

interface TurmaFormDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onCreated?: (turma: TurmaAcompanhamento) => void;
}

export function TurmaFormDialog({
	open,
	onOpenChange,
	onCreated,
}: TurmaFormDialogProps) {
	const [nome, setNome] = useState("");
	const [camada, setCamada] = useState<CamadaTerritorial>("bairro");
	const [grupos, setGrupos] = useState<string[]>([]);
	const [status, setStatus] = useState<string[]>([]);
	const [cohortes, setCohortes] = useState<string[]>([]);
	const [selecionadas, setSelecionadas] = useState<string[]>([]);

	// Zera o formulário por completo — usado ao FECHAR o modal (Cancelar, X,
	// Esc, clique fora) e após criar, para a próxima abertura vir limpa.
	const resetForm = () => {
		setNome("");
		setCamada("bairro");
		setGrupos([]);
		setStatus([]);
		setCohortes([]);
		setSelecionadas([]);
	};

	const handleOpenChange = (next: boolean) => {
		if (!next) {
			resetForm();
		}
		onOpenChange(next);
	};

	const filtros = useMemo(() => ({ grupos, status, cohortes }), [grupos, status, cohortes]);
	const filtrosDebounced = useDebouncedValue(filtros, 400);

	const { data, isPending } = useQuery({
		queryKey: [
			"turmaPreview",
			camada,
			filtrosDebounced.grupos,
			filtrosDebounced.status,
			filtrosDebounced.cohortes,
		],
		queryFn: ({ signal }) =>
			apiService.getRegularidadePorCamada(
				camada,
				{
					statuses:
						filtrosDebounced.status.length > 0
							? filtrosDebounced.status
							: undefined,
					cohortes:
						filtrosDebounced.cohortes.length > 0
							? filtrosDebounced.cohortes
							: undefined,
					grupo:
						filtrosDebounced.grupos.length > 0
							? filtrosDebounced.grupos
							: undefined,
				},
				false,
				signal,
			),
		enabled: open,
		staleTime: 30 * 60 * 1000,
		placeholderData: keepPreviousData,
	});

	const features = useMemo(() => data?.features ?? [], [data]);

	const createMutation = useMutation({
		mutationFn: (body: TurmaCreateRequest) => apiService.createTurma(body),
		onSuccess: (turma) => {
			toast.success("Turma criada", { id: "turma-create" });
			handleOpenChange(false);
			onCreated?.(turma);
		},
		onError: (error: Error) => {
			toast.error(
				error.message && error.message !== "Error"
					? `Não foi possível criar a turma: ${error.message}`
					: "Não foi possível criar a turma",
				{ id: "turma-create" },
			);
		},
	});

	const toggle = (id: string) => {
		setSelecionadas((prev) =>
			prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
		);
	};

	const gruposRegioes = useMemo(() => {
		const agrupados = new Map<string, RegiaoRegularidadeFeature[]>();
		for (const f of features) {
			const titulo =
				camada === "bairro"
					? (f.properties.nome_regiao_administrativa ?? "Outros")
					: "";
			const lista = agrupados.get(titulo) ?? [];
			lista.push(f);
			agrupados.set(titulo, lista);
		}
		return Array.from(agrupados.entries()).map(([titulo, items]) => ({
			titulo,
			items: items.sort((a, b) =>
				(a.properties.nome ?? "").localeCompare(b.properties.nome ?? "", "pt-BR"),
			),
		}));
	}, [features, camada]);

	const valido = nome.trim().length >= 3 && selecionadas.length >= 1;

	const chips = selecionadas.slice(0, 5).map((id) => {
		const f = features.find((ff) => regiaoId(ff.properties) === id);
		return { id, nome: f?.properties.nome ?? id };
	});

	const submit = () => {
		const regioes = selecionadas.map((id) => {
			const f = features.find((ff) => regiaoId(ff.properties) === id);
			return { id, nome: f?.properties.nome ?? id };
		});
		createMutation.mutate({
			nome: nome.trim(),
			camada,
			regioes,
			grupos,
			status,
			cohortes,
		});
	};

	const emptyFilters: DashboardFilterValues = {};

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent className="flex h-[min(760px,90dvh)] max-w-5xl flex-col overflow-hidden">
				<DialogHeader className="shrink-0">
					<DialogTitle>Criar turma de acompanhamento</DialogTitle>
					<DialogDescription>
						Defina o recorte e confira a prévia antes de salvar.
					</DialogDescription>
				</DialogHeader>

				<div className="grid min-h-0 flex-1 gap-6 md:grid-cols-[1fr_400px]">
					{/* Coluna esquerda: formulário e seleção de regiões */}
					<div className="flex min-h-0 flex-col space-y-4">
						<div className="space-y-1.5">
							<Label htmlFor="turma-nome">Nome da turma</Label>
							<Input
								id="turma-nome"
								value={nome}
								onChange={(e) => setNome(e.target.value)}
								placeholder="Ex.: Freguesia e Pechincha • Crianças"
							/>
						</div>

						<div className="space-y-1.5">
							<Label>Grupo</Label>
							<BadgeSelect
								field="grupos"
								value={grupos}
								onChange={setGrupos}
								transformLabel={(l) => GRUPO_LABELS[l] ?? l}
								emptyFilters={emptyFilters}
							/>
						</div>

						<div className="space-y-1.5">
							<Label>Status</Label>
							<BadgeSelect
								field="status_list"
								value={status}
								onChange={setStatus}
								transformLabel={(l) => STATUS_LABELS[l] ?? l}
								emptyFilters={emptyFilters}
							/>
						</div>

						<div className="space-y-1.5">
							<Label>Período de ingresso</Label>
							<LazyFilterMultiSelect
								field="cohorts"
								filters={emptyFilters}
								value={cohortes}
								onSelect={setCohortes}
								placeholder="Meses de ingresso"
								defaultLabel="Todos os meses"
							/>
						</div>

						<div className="space-y-1.5">
							<Label>Camada territorial</Label>
							<Tabs
								value={camada}
								onValueChange={(v) => {
									setCamada(v as CamadaTerritorial);
									setSelecionadas([]); // ids colidem entre camadas
								}}
							>
								<TabsList className="h-auto flex-wrap">
									<TabsTrigger value="bairro">Bairros</TabsTrigger>
									<TabsTrigger value="ra">RAs</TabsTrigger>
									<TabsTrigger value="cas">CAS</TabsTrigger>
									<TabsTrigger value="cre">CRE</TabsTrigger>
									<TabsTrigger value="ap">APs</TabsTrigger>
								</TabsList>
							</Tabs>
						</div>

						{/* Bloco de regiões com alturas fixas — não muda o tamanho do modal */}
						<div className="flex min-h-0 flex-1 flex-col space-y-2">
							<Label>Regiões</Label>

							{/* Chips dos selecionados, acima — altura reservada */}
							<div className="flex h-8 shrink-0 flex-wrap items-center gap-1.5 overflow-hidden">
								{chips.length > 0 ? (
									<>
										{chips.map((chip) => (
											<span
												key={chip.id}
												className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
											>
												{chip.nome}
												<button
													type="button"
													onClick={() => toggle(chip.id)}
													className="text-muted-foreground hover:text-foreground"
													aria-label={`Remover ${chip.nome}`}
												>
													<X className="h-3 w-3" />
												</button>
											</span>
										))}
										{selecionadas.length > 5 && (
											<span className="text-xs text-muted-foreground">
												+{selecionadas.length - 5}
											</span>
										)}
									</>
								) : (
									<span className="text-xs text-muted-foreground">
										Nenhuma região selecionada
									</span>
								)}
							</div>

							{/* Lista com checkbox — rola internamente */}
							<div className="min-h-0 flex-1 overflow-y-auto rounded-md border">
								{isPending ? (
									<p className="p-3 text-sm text-muted-foreground">
										Carregando regiões…
									</p>
								) : features.length === 0 ? (
									<p className="p-3 text-sm text-muted-foreground">
										Nenhuma região disponível
									</p>
								) : (
									gruposRegioes.map((grupo) => (
										<div key={grupo.titulo || "geral"}>
											{grupo.titulo && (
												<div className="bg-muted px-3 py-1 text-xs font-semibold">
													{grupo.titulo}
												</div>
											)}
											{grupo.items.map((f) => {
												const id = regiaoId(f.properties);
												const selecionado = selecionadas.includes(id);
												return (
													<button
														type="button"
														key={id}
														onClick={() => toggle(id)}
														className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted"
													>
														<span
															className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
																selecionado
																	? "border-primary bg-primary text-primary-foreground"
																	: "border-input"
															}`}
														>
															{selecionado && <Check className="h-3 w-3" />}
														</span>
														<span>{f.properties.nome}</span>
													</button>
												);
											})}
										</div>
									))
								)}
							</div>

							{/* Contagem, abaixo — altura reservada */}
							<p className="h-4 shrink-0 text-xs text-muted-foreground">
								{selecionadas.length > 0
									? `${selecionadas.length} ${
											selecionadas.length === 1
												? CAMADA_SINGULAR[camada]
												: CAMADA_PLURAL[camada]
									  } selecionado${selecionadas.length === 1 ? "" : "s"}`
									: "Selecione ao menos uma região"}
							</p>
						</div>
					</div>

					{/* Coluna direita: prévia do mapa (altura fixa) */}
					<div className="flex min-h-0 flex-col space-y-1.5">
						<Label>Prévia do mapa</Label>
						<TurmaPreview
							features={features}
							selecionadas={selecionadas}
							carregando={isPending}
						/>
					</div>
				</div>

				<DialogFooter className="shrink-0">
					<Button variant="outline" onClick={() => handleOpenChange(false)}>
						Cancelar
					</Button>
					<Button
						disabled={!valido || createMutation.isPending}
						onClick={submit}
					>
						{createMutation.isPending && (
							<Loader2 className="mr-1 h-4 w-4 animate-spin" />
						)}
						Criar turma
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
