"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { Skeleton } from "@/app/components/ui/skeleton";
import { apiService } from "@/app/services/api";

import { BarraFechada } from "./BarraFechada";
import { CardsRow } from "./CardsRow";
import { PainelFooter } from "./PainelFooter";
import { PainelHeader } from "./PainelHeader";
import { RegularidadeGeralCard } from "./RegularidadeGeralCard";
import { VariacaoProtocoloCard } from "./VariacaoProtocoloCard";
import type { JanelaComparacao } from "./types";

/** Prefixo da chave do localStorage da última semana de referência vista (§2.4). */
const CHAVE_SEMANA_VISTA = "atualizacoes-painel:semana-vista";

/**
 * Chave da semana vista POR USUÁRIO.
 *
 * A chave é por identidade porque o `localStorage` é do NAVEGADOR, não da
 * sessão: com uma chave única, o 2º usuário a entrar no mesmo navegador herdava
 * a semana vista do anterior e o badge "DADOS ATUALIZADOS" nunca aparecia.
 * O sufixo é o `sub` do token (UUID opaco do Keycloak) — nunca CPF nem e-mail,
 * para não persistir dado pessoal no navegador. O único valor gravado é a
 * semana de referência (ex.: "2026-11-30").
 */
function chaveSemanaVista(userId: string): string {
	return `${CHAVE_SEMANA_VISTA}:${userId}`;
}

/**
 * Painel de Atualizações da Busca Individual — raiz (§9 da doc).
 *
 * - Busca o endpoint SEM camada/região: o painel segue os ACESSOS do usuário
 *   (a RLS do data-proxy define o recorte) — sem acoplar aos filtros da busca.
 * - Seletor de janela de comparação (1 | 2 | 4 semanas, default 1 = semana
 *   anterior): muda a query key; `keepPreviousData` mantém os números atuais
 *   enquanto a nova janela carrega (sem piscar o esqueleto).
 * - Gate no cliente é só o flag da resposta: `can_view_atualizacoes=false`
 *   → não renderiza nada (§10).
 * - Estado inicial FECHADO; `data=null` → barra "Sem indicadores para esta
 *   região" sem botão de abrir.
 * - `userId` (o `sub` do token) isola o badge "DADOS ATUALIZADOS" por usuário
 *   no mesmo navegador.
 */
export function AtualizacoesPainel({ userId }: { userId?: string }) {
	const [aberto, setAberto] = useState(false);
	const [badgeDadosAtualizados, setBadgeDadosAtualizados] = useState(false);
	const [janelaComparacao, setJanelaComparacao] = useState<JanelaComparacao>(1);

	const { data, isFetching } = useQuery({
		queryKey: ["atualizacoes-regionais", janelaComparacao],
		queryFn: ({ signal }) =>
			apiService.getAtualizacoesRegionais(janelaComparacao, signal),
		staleTime: 15 * 60 * 1000, // o backend já cacheia por 15 min
		placeholderData: keepPreviousData, // loading não bloqueante na troca de janela
		refetchOnWindowFocus: false,
	});

	// DADOS ATUALIZADOS: aparece quando a semana de referência muda; some no
	// 2º acesso com a mesma semana. Leitura no useEffect (evita mismatch de
	// hidratação — §2.4); o setState é deferido para depois do efeito
	// (sincroniza só o sistema externo — localStorage).
	//
	// Sem `userId` ainda (token/`sub` indisponível) não lê nem grava: escrever
	// numa chave compartilhada devolveria o bug do 2º usuário no navegador.
	useEffect(() => {
		const semana = data?.meta.semana_referencia;
		if (!semana || !userId) {
			return;
		}
		const chave = chaveSemanaVista(userId);
		const vista = localStorage.getItem(chave);
		localStorage.setItem(chave, semana);
		// Chave global legada (antes de existir o sufixo por usuário): sem como
		// atribuir a quem pertence, é descartada.
		localStorage.removeItem(CHAVE_SEMANA_VISTA);
		queueMicrotask(() => setBadgeDadosAtualizados(vista !== semana));
	}, [data?.meta.semana_referencia, userId]);

	// Gate (b): o backend decide a regra de permissão.
	if (data && !data.can_view_atualizacoes) {
		return null;
	}

	const semDados = Boolean(data && data.data === null);

	if (!aberto) {
		return (
			<BarraFechada
				status={semDados ? "sem-indicadores" : "oculto"}
				onAbrir={() => setAberto(true)}
				badgeDadosAtualizados={badgeDadosAtualizados}
			/>
		);
	}

	return (
		<section
			aria-label="Painel de Atualizações"
			aria-busy={isFetching}
			className="animate bg-card font-inter text-card-foreground space-y-5 rounded-xl border p-6 shadow-sm"
		>
			{isFetching && !data ? (
				<Esqueleto />
			) : data?.data ? (
				<>
					<PainelHeader
						data={data.data}
						badgeDadosAtualizados={badgeDadosAtualizados}
						janelaComparacao={janelaComparacao}
						onJanelaChange={setJanelaComparacao}
						janelaCarregando={isFetching}
						onFechar={() => setAberto(false)}
					/>
					<div className="grid items-stretch gap-5 lg:grid-cols-[3fr_5fr]">
						<RegularidadeGeralCard
							dados={data.data.regularidade}
							temComparativo={data.meta.tem_comparativo}
						/>
						<VariacaoProtocoloCard
							protocolos={data.data.protocolos}
							temComparativo={data.meta.tem_comparativo}
							janelaComparacao={data.meta.semanas_comparacao}
						/>
					</div>
					<CardsRow
						data={data.data}
						cards={data.meta.cards}
						temComparativo={data.meta.tem_comparativo}
						janelaComparacao={data.meta.semanas_comparacao}
					/>
					<PainelFooter
						semanaComparacao={data.meta.semana_comparacao}
						temComparativo={data.meta.tem_comparativo}
						escopoRestrito={data.meta.escopo_restrito}
					/>
				</>
			) : (
				<p className="text-sm text-muted-foreground">
					Sem indicadores para esta região
				</p>
			)}
		</section>
	);
}

function Esqueleto() {
	return (
		// biome-ignore lint/a11y/useAriaPropsSupportedByRole: <explanation>
		<div className="space-y-5" aria-label="Carregando painel de atualizações">
			<div className="flex items-center justify-between">
				<div className="space-y-2">
					<Skeleton className="h-3 w-28" />
					<Skeleton className="h-6 w-56" />
				</div>
				<Skeleton className="h-9 w-28" />
			</div>
			<div className="grid gap-5 lg:grid-cols-[3fr_5fr]">
				<Skeleton className="h-66 w-full rounded-xl" />
				<Skeleton className="h-66 w-full rounded-xl" />
			</div>
			<div className="grid gap-5 lg:grid-cols-3">
				<Skeleton className="h-66 w-full rounded-xl" />
				<Skeleton className="h-66 w-full rounded-xl" />
				<Skeleton className="h-66 w-full rounded-xl" />
			</div>
		</div>
	);
}
