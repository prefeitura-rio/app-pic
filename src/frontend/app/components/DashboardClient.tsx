/** biome-ignore-all lint/correctness/useExhaustiveDependencies: to be refactored */
"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	AlertCircle,
	Activity,
	BarChart3,
	Loader2,
	RefreshCw,
	Search,
	Target,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useState,
	useTransition,
} from "react";
import { toast } from "sonner";
import { AcordoResultadosTab } from "@/app/components/AcordoResultadosTab";
import { DashboardHeader } from "@/app/components/DashboardHeader";
import { Footer } from "@/app/components/Footer";
import { MonitoramentoTab } from "@/app/components/MonitoramentoTab";
import { OverviewTab } from "@/app/components/OverviewTab";
import { SmeFrozenNotice } from "./SmeFrozenNotice";
import { ProfessionalTab } from "@/app/components/ProfessionalTab";
import { TermsDialog } from "@/app/components/TermsDialog";
import { Button } from "@/app/components/ui/button";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@/app/components/ui/tabs";
import { useForcePolicySyncOnLogin } from "@/app/hooks/useForcePolicySyncOnLogin";
import { apiService } from "@/app/services/api";
import type {
	DashboardFilterValues,
	GeospatialFilters,
	Participante,
	ParticipantFilters,
	SortOrder,
} from "@/app/types";

interface UserInfo {
	name?: string | null;
	email?: string | null;
	preferred_username?: string | null;
	given_name?: string | null;
	family_name?: string | null;
	sub?: string | null;
	iat?: number;
	exp?: number;
}

const PAGE_SIZE = 50;

/**
 * Baixa um CSV servido via server-side streaming, com feedback contínuo de
 * progresso (MB recebidos) e montagem do Blob ao final. Compartilhado pelos
 * downloads de participantes e de buscas ativas.
 */
async function streamCsvDownload(
	fetchResponse: () => Promise<Response>,
	toastId: string,
	filename: string,
): Promise<void> {
	const startTime = performance.now();

	try {
		toast.loading("⏳ Aguardando servidor...", {
			id: toastId,
			duration: Infinity,
		});

		const response = await fetchResponse();

		if (!response.body) {
			throw new Error("Stream não disponível no response");
		}

		const reader = response.body.getReader();
		const chunks: Uint8Array[] = [];
		let receivedBytes = 0;

		// Leitura do stream chunk a chunk — mostra MB recebidos sem estimativas
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;

			chunks.push(value);
			receivedBytes += value.byteLength;

			const receivedMB = (receivedBytes / 1024 / 1024).toFixed(1);
			toast.loading(`📥 Baixando... ${receivedMB} MB`, {
				id: toastId,
				duration: Infinity,
			});
		}

		// Montar o Blob a partir dos chunks acumulados
		const totalLength = chunks.reduce((sum, c) => sum + c.byteLength, 0);
		const merged = new Uint8Array(totalLength);
		let offset = 0;
		for (const chunk of chunks) {
			merged.set(chunk, offset);
			offset += chunk.byteLength;
		}
		const blob = new Blob([merged], { type: "text/csv;charset=utf-8;" });

		// Disparar o download
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = filename;

		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);
		URL.revokeObjectURL(url);

		const totalTime = ((performance.now() - startTime) / 1000).toFixed(1);
		const fileSize = (blob.size / 1024 / 1024).toFixed(1);

		toast.success(`✅ Download concluído (${fileSize} MB em ${totalTime}s)`, {
			id: toastId,
			duration: 6000,
		});
	} catch (error) {
		console.error("Download error:", error);
		toast.error("❌ Erro ao baixar dados. Tente novamente.", {
			id: toastId,
			duration: 5000,
		});
	}
}

/**
 * Main Dashboard Orchestrator Component.
 *
 * Arquitetura Híbrida (OTIMIZADA):
 * 1. Inicialização: Carrega currentUser + dashboard + participants em PARALELO
 *    (elimina waterfall de auth, reduz tempo de ~11s para ~7s)
 * 2. Overview tab: Chama /dashboard com filtros para recalcular métricas
 * 3. Professional tab: Chama /participants com filtros + paginação
 * 4. Trocar de aba: NÃO faz chamadas (usa cache do TanStack Query)
 * 5. Filtros: Recarrega apenas o endpoint necessário
 * 6. Errors: Backend retorna 401/403, frontend redireciona para /login
 */
export function DashboardClient({
	userInfo,
	isFreshLogin = false,
}: {
	userInfo?: UserInfo | null;
	isFreshLogin?: boolean;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();

	// Chave do sessionStorage com o estado da página (filtros, aba, paginação,
	// ordenação).
	const STORAGE_KEY = "dashboard-state";

	// Termo de responsabilidade
	// Novo login → Server Component detecta fresh_login → isFreshLogin=true → "0"
	// Aceite → sessionStorage vai pra "1" e fica assim até novo login
	const TERMS_KEY = "terms-accepted";

	// Fresh login: descarta o cache do TanStack Query do usuário anterior.
	//
	// HISTÓRICO DE ABORDAGENS (para entender por que useLayoutEffect):
	//
	// 1ª tentativa — queryClient.clear() num useState initializer:
	//    Problema: clear() destrói a estrutura interna de observers do TanStack
	//    Query. Os useQuery hooks registram observers mas não encontram a entrada
	//    no cache → queryFn nunca é invocado → isLoading=true infinito sem
	//    nenhuma request no Network tab.
	//
	// 2ª tentativa — queryClient.removeQueries() num useState initializer:
	//    Problema: useState initializers devem ser funções puras (sem side
	//    effects). No React 19 + Next.js 16 App Router, a fronteira RSC→Client
	//    envolve múltiplas fases de render onde inicializadores com side effects
	//    causam comportamento não-determinístico (o initializer pode rodar em
	//    momentos e contextos diferentes do esperado).
	//    Adicionalmente, a leitura de document.cookie no cliente cria uma race
	//    condition com a hidratação: o cookie pode não estar visível ainda quando
	//    o initializer roda.
	//
	// 3ª tentativa (atual) — useLayoutEffect com isFreshLogin como prop:
	//    O Server Component (page.tsx) lê o cookie fresh_login de forma
	//    determinística no servidor e passa o valor como prop booleana. O cookie
	//    é apagado no servidor (cookieStore.delete), então o cliente nunca o vê.
	//    O useLayoutEffect roda após o mount completo mas antes do paint — e,
	//    crucialmente, ANTES que o TanStack Query v5 agende seus fetches (que
	//    também usam useLayoutEffect internamente). Isso garante que o cache está
	//    limpo quando os observers fazem o primeiro fetch.
	useLayoutEffect(() => {
		if (!isFreshLogin) return;

		console.log(
			"[DashboardClient][fresh-login] isFreshLogin=true — limpando cache",
		);
		console.log(
			"[DashboardClient][fresh-login] queries antes do removeQueries:",
			queryClient
				.getQueryCache()
				.getAll()
				.map((q) => ({
					key: JSON.stringify(q.queryKey),
					status: q.state.status,
					fetchStatus: q.state.fetchStatus,
				})),
		);

		queryClient.removeQueries();
		sessionStorage.removeItem(STORAGE_KEY);
		sessionStorage.setItem(TERMS_KEY, "0");

		console.log(
			"[DashboardClient][fresh-login] removeQueries() concluído, queries restantes:",
			queryClient.getQueryCache().getAll().length,
		);
		// isFreshLogin é uma prop constante (definida no servidor, nunca muda
		// durante o ciclo de vida do componente) — sem risco de loop infinito.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isFreshLogin]);

	// isFreshLogin=true significa novo login — termos devem ser aceitos novamente.
	// Sem fresh login, lê o estado salvo no sessionStorage.
	const [termsAccepted, setTermsAccepted] = useState<boolean>(() => {
		if (typeof window === "undefined") return true;
		if (isFreshLogin) return false; // novo login sempre pede aceite dos termos
		try {
			return sessionStorage.getItem(TERMS_KEY) === "1";
		} catch {
			return true;
		}
	});

	const handleTermsAccept = () => {
		try {
			sessionStorage.setItem(TERMS_KEY, "1");
		} catch {
			// Storage bloqueado: aceite vale apenas para a sessão atual.
		}
		setTermsAccepted(true);
	};

	// State para filtros e paginação (com restauração do sessionStorage).
	// Com isFreshLogin=true ignoramos o sessionStorage — o useLayoutEffect vai
	// limpá-lo logo após o mount, mas os initializers rodam antes disso.
	// Retornar os defaults diretamente evita restaurar estado de sessão antiga.
	const [overviewFilters, setOverviewFilters] = useState<DashboardFilterValues>(
		() => {
			if (typeof window === "undefined" || isFreshLogin) return {};
			try {
				const saved = sessionStorage.getItem(STORAGE_KEY);
				if (saved) {
					const parsed = JSON.parse(saved);
					return parsed.overviewFilters || {};
				}
			} catch (e) {
				console.error("Error restoring overview filters:", e);
			}
			return {};
		},
	);

	const [professionalFilters, setProfessionalFilters] =
		useState<ParticipantFilters>(() => {
			if (typeof window === "undefined" || isFreshLogin) return {};
			try {
				const saved = sessionStorage.getItem(STORAGE_KEY);
				if (saved) {
					const parsed = JSON.parse(saved);
					return parsed.professionalFilters || {};
				}
			} catch (e) {
				console.error("Error restoring professional filters:", e);
			}
			return {};
		});

	// O tipo de camada padrão ao abrir a visualização geoespacial é "BAIRRO":
	// a primeira query de camadas já nasce filtrada, evitando baixar as 4470+
	// camadas inteiras no primeiro fetch do mapa.
	const [geospatialFilters, setGeospatialFilters] = useState<GeospatialFilters>(
		() => {
			const DEFAULT: GeospatialFilters = { tipo_camada: "BAIRRO" };
			if (typeof window === "undefined" || isFreshLogin) return DEFAULT;
			try {
				const saved = sessionStorage.getItem(STORAGE_KEY);
				if (saved) {
					const parsed = JSON.parse(saved);
					const restored = parsed.geospatialFilters;
					if (restored && Object.keys(restored).length > 0) return restored;
				}
			} catch (e) {
				console.error("Error restoring geospatial filters:", e);
			}
			return DEFAULT;
		},
	);

	const [professionalPage, setProfessionalPage] = useState(() => {
		if (typeof window === "undefined" || isFreshLogin) return 1;
		try {
			const saved = sessionStorage.getItem(STORAGE_KEY);
			if (saved) {
				const parsed = JSON.parse(saved);
				return parsed.professionalPage || 1;
			}
		} catch (e) {
			console.error("Error restoring professional page:", e);
		}
		return 1;
	});

	const [activeTab, setActiveTab] = useState<
		"overview" | "acordo" | "professional" | "mapas"
	>(() => {
		if (typeof window === "undefined" || isFreshLogin) return "professional";
		try {
			const saved = sessionStorage.getItem(STORAGE_KEY);
			if (saved) {
				const parsed = JSON.parse(saved);
				return parsed.activeTab || "professional";
			}
		} catch (e) {
			console.error("Error restoring active tab:", e);
		}
		return "professional";
	});

	const [, startTransition] = useTransition();
	const [bypassCacheDashboardTimestamp, setBypassCacheDashboardTimestamp] =
		useState<number | null>(null);
	const [bypassCacheAcordoTimestamp, setBypassCacheAcordoTimestamp] = useState<
		number | null
	>(null);
	const [
		bypassCacheParticipantsTimestamp,
		setBypassCacheParticipantsTimestamp,
	] = useState<number | null>(null);
	const [bypassCacheGeospatialTimestamp, setBypassCacheGeospatialTimestamp] =
		useState<number | null>(null);

	// Lazy load: mapa geoespacial só carrega quando o usuário abre o collapsible
	const [geospatialMapOpen, setGeospatialMapOpen] = useState(false);

	// State para ordenação (com restauração do sessionStorage)
	const [sortBy, setSortBy] = useState<string | null>(() => {
		if (typeof window === "undefined" || isFreshLogin) return null;
		try {
			const saved = sessionStorage.getItem(STORAGE_KEY);
			if (saved) {
				const parsed = JSON.parse(saved);
				return parsed.sortBy || null;
			}
		} catch (e) {
			console.error("Error restoring sortBy:", e);
		}
		return null;
	});

	const [sortOrder, setSortOrder] = useState<SortOrder>(() => {
		if (typeof window === "undefined" || isFreshLogin) return "asc";
		try {
			const saved = sessionStorage.getItem(STORAGE_KEY);
			if (saved) {
				const parsed = JSON.parse(saved);
				return parsed.sortOrder || "asc";
			}
		} catch (e) {
			console.error("Error restoring sortOrder:", e);
		}
		return "asc";
	});

	// V2 detail — pilha de perfis. Clique na tabela reinicia a pilha; links
	// de mãe/filho empilham; fechar desempilha (o modal só fecha quando a
	// pilha esvazia).
	const [detailIdStack, setDetailIdStack] = useState<string[]>([]);
	const selectedParticipantId =
		detailIdStack.length > 0 ? detailIdStack[detailIdStack.length - 1] : null;

	// V2 detail fetch
	const {
		data: participantDetailResponse,
		isLoading: detailLoading,
		error: detailError,
	} = useQuery({
		queryKey: ["participantDetailV2", selectedParticipantId],
		queryFn: () => apiService.getParticipantDetailV2(selectedParticipantId!),
		enabled: !!selectedParticipantId,
		staleTime: 5 * 60 * 1000,
	});

	const selectedParticipant: Participante | null =
		participantDetailResponse?.data ?? null;

	// Persistir estado no sessionStorage sempre que mudar
	useEffect(() => {
		if (typeof window === "undefined") return;

		try {
			const state = {
				overviewFilters,
				professionalFilters,
				geospatialFilters,
				professionalPage,
				activeTab,
				sortBy,
				sortOrder,
			};
			sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
		} catch (e) {
			console.error("Error saving state to sessionStorage:", e);
		}
	}, [
		overviewFilters,
		professionalFilters,
		geospatialFilters,
		professionalPage,
		activeTab,
		sortBy,
		sortOrder,
	]);

	// Força sincronização completa de policies no primeiro acesso pós-login OAuth.
	const forceSync = useForcePolicySyncOnLogin();

	// Verificação prévia de permissões (evita chamadas desnecessárias)
	const {
		data: currentUser,
		isLoading: currentUserLoading,
		error: currentUserError,
	} = useQuery({
		queryKey: ["currentUser"],
		queryFn: () =>
			apiService.getCurrentUser(forceSync ? { force_sync: true } : {}),
		staleTime: 10 * 60 * 1000, // 10 minutos
		retry: false, // Não retry em caso de 403/401
		refetchOnMount: "always", // Sempre consulta /me ao montar (permissões podem ter mudado)
	});

	// Redirect se usuário não autorizado
	useEffect(() => {
		if (currentUserError) {
			// Erro já foi tratado por handleResponse() que faz redirect
			return;
		}

		// Se usuário carregou mas está inativo, o backend vai retornar 403
		// e handleResponse() vai redirecionar para /login?error=InactiveUser
		if (currentUser && !currentUser.active) {
			router.push("/login?error=InactiveUser");
		}
	}, [currentUser, currentUserError, router]);

	// TanStack Query para Dashboard (Visão Geral)
	// OTIMIZAÇÃO: Roda em paralelo com currentUser (não espera auth terminar)
	// O backend já valida auth e retorna 401/403 se não autorizado
	const {
		data: dashboardResponse,
		isFetching: dashboardFetching,
		error: dashboardError,
	} = useQuery({
		queryKey: ["dashboardV2", overviewFilters, bypassCacheDashboardTimestamp],
		queryFn: async ({ queryKey }) => {
			const timestamp = queryKey[queryKey.length - 1] as number | null;
			const shouldBypassCache = timestamp !== null;

			const result = await apiService.getDashboardV2({
				...overviewFilters,
				...(shouldBypassCache && { bypass_cache: true }),
			});

			if (shouldBypassCache) {
				setBypassCacheDashboardTimestamp(null);
			}

			return result;
		},
		staleTime: 5 * 60 * 1000, // 5 minutos
		placeholderData: (prev) => prev, // Mantém dados antigos enquanto carrega novos (sem piscar)
		enabled: activeTab === "overview", // Lazy load: só busca quando a aba é acessada
	});

	// TanStack Query para o Acordo de Resultados 2026 (aba própria)
	// Escopo fixo server-side (cohorts até 2026-03-01); sem filtros de tela.
	const { data: acordoResponse, isFetching: acordoFetching } = useQuery({
		queryKey: ["acordoResultados", bypassCacheAcordoTimestamp],
		queryFn: async ({ queryKey }) => {
			const timestamp = queryKey[queryKey.length - 1] as number | null;
			const shouldBypassCache = timestamp !== null;

			const result = await apiService.getAcordoResultados(shouldBypassCache);

			if (shouldBypassCache) {
				setBypassCacheAcordoTimestamp(null);
			}

			return result;
		},
		staleTime: 5 * 60 * 1000, // 5 minutos
		placeholderData: (prev) => prev, // Mantém dados antigos enquanto carrega novos (sem piscar)
		enabled: activeTab === "acordo", // Lazy load: só busca quando a aba é acessada
	});

	// V2 — Participants (Busca Individual)
	// Substitui getParticipants V1 pelo endpoint enxuto (13 campos)
	const participantsQueryKey = [
		"participantsV2",
		professionalFilters,
		professionalPage,
		sortBy,
		sortOrder,
		bypassCacheParticipantsTimestamp,
	];

	const fetchParticipants = useCallback(async () => {
		const shouldBypassCache = bypassCacheParticipantsTimestamp !== null;

		const result = await apiService.getParticipantsV2(
			{
				...professionalFilters,
				...(sortBy && { sort_by: sortBy, sort_order: sortOrder }),
				...(shouldBypassCache && { bypass_cache: true }),
			},
			professionalPage,
			PAGE_SIZE,
		);

		if (shouldBypassCache) {
			setBypassCacheParticipantsTimestamp(null);
		}

		return result;
	}, [
		professionalFilters,
		sortBy,
		sortOrder,
		professionalPage,
		bypassCacheParticipantsTimestamp,
	]);

	const {
		data: participantsResponse,
		isLoading: participantsLoading,
		isFetching: participantsFetching,
		error: participantsError,
	} = useQuery({
		queryKey: participantsQueryKey,
		queryFn: fetchParticipants,
		staleTime: 5 * 60 * 1000, // 5 minutos
		placeholderData: (prev) => prev, // Mantém dados antigos enquanto carrega novos
		refetchOnMount: "always", // Sempre consulta /participants ao montar a página
		// Camada extra de segurança: erros de auth (401/403) já disparam redirect em
		// handleResponse() — não há nada útil que um retry possa fazer aqui.
		// O QueryProvider já tem retry condicional global, mas ser explícito nestas
		// queries críticas evita regressões futuras caso o default global mude.
		retry: false,
	});

	// GARANTIA DE DISPARO DO LOAD INICIAL.
	// Em raros casos (corrida de mount/hydration do TanStack Query), os
	// observers ficam presos no estado otimista de "fetching" sem nunca
	// despachar o fetch real — sintoma: loader infinito sem /me e /participants
	// na rede. Este efeito dispara as duas chamadas críticas imperativamente,
	// ignorando o mount heuristic. fetchQuery é seguro: se a query já está em
	// voo ele retorna a mesma promise (dedupe), e se está fresca não refaz a
	// rede (respeita staleTime).
	useEffect(() => {
		void queryClient
			.fetchQuery({
				queryKey: ["currentUser"],
				queryFn: () =>
					apiService.getCurrentUser(forceSync ? { force_sync: true } : {}),
				staleTime: 10 * 60 * 1000,
				retry: false,
			})
			.catch(() => {
				// 401/403/redirect já tratados em handleResponse()
			});

		void queryClient
			.fetchQuery({
				queryKey: participantsQueryKey,
				queryFn: fetchParticipants,
				staleTime: 5 * 60 * 1000,
			})
			.catch(() => {
				// idem
			});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// TanStack Query para Geospatial Layers (Mapa) — LAZY
	// Só carrega quando a aba "professional" está ativa E o mapa foi aberto.
	// Filtros e bypassCacheTimestamp incluídos no queryKey para refetch automático.
	const geospatialEnabled = activeTab === "professional" && geospatialMapOpen;

	const { data: geospatialLayersResponse, isFetching: geospatialFetching } =
		useQuery({
			queryKey: [
				"geospatialLayers",
				geospatialFilters,
				bypassCacheGeospatialTimestamp,
			],
			queryFn: async ({ queryKey }) => {
				const filters = queryKey[1] as GeospatialFilters;
				const timestamp = queryKey[2] as number | null;
				const shouldBypassCache = timestamp !== null;

				const result = await apiService.getGeospatialLayers(
					filters,
					shouldBypassCache,
				);

				if (shouldBypassCache) {
					setBypassCacheGeospatialTimestamp(null);
				}

				return result;
			},
			enabled: geospatialEnabled,
			staleTime: 30 * 60 * 1000, // 30 minutos (dados geográficos mudam raramente)
			placeholderData: (prev) => prev,
		});

	const geospatialLayers = geospatialLayersResponse?.data || [];

	// Determina se usuário pode ver dashboard baseado em currentUser (já carregado
	// em paralelo com participants). A regra espelha o backend: secretarias_acesso
	// com as 3 secretarias ou is_super_admin equivale a "TODOS".
	// Isso elimina a dependência de dashboardResponse para mostrar/esconder a aba,
	// permitindo que o dashboard carregue lazily apenas quando a aba é acessada.
	const _ALL_SECRETARIAS = new Set(["SMAS", "SME", "SMS"]);
	const canViewDashboard =
		!currentUser ||
		currentUser.is_super_admin ||
		(currentUser.secretarias_acesso?.length === 3 &&
			currentUser.secretarias_acesso.every((s) => _ALL_SECRETARIAS.has(s)));

	// Aviso de congelamento da SME: visível apenas para quem tem acesso à
	// Educação (super admin incluído). Só avalia após o currentUser carregar
	// para não "piscar" antes de saber as permissões.
	const canSeeSmeNotice = Boolean(
		currentUser &&
			(currentUser.is_super_admin ||
				currentUser.secretarias_acesso?.includes("SME")),
	);

	// Force professional tab if user cannot view dashboard.
	// Ajuste feito durante a renderização (não em um efeito): a própria condição
	// (`activeTab === "overview"`) deixa de ser verdadeira após o ajuste, então
	// não há loop, e evita o "flash" da aba Visão Geral antes do commit.
	if (!canViewDashboard && activeTab !== "professional") {
		setActiveTab("professional");
	}

	// ─── DIAGNÓSTICO ──────────────────────────────────────────────────────────
	// Logs temporários para identificar a causa do loading infinito.
	// Remover após confirmação de que o problema foi resolvido.

	// Log de mount: estado inicial do QueryClient e cookies visíveis no cliente.
	useEffect(() => {
		console.group("[DashboardClient][MOUNT]");
		console.log("isFreshLogin prop:", isFreshLogin);
		console.log(
			"QueryClient cache ao montar:",
			queryClient
				.getQueryCache()
				.getAll()
				.map((q) => ({
					key: JSON.stringify(q.queryKey),
					status: q.state.status,
					fetchStatus: q.state.fetchStatus,
					dataUpdatedAt: q.state.dataUpdatedAt,
				})),
		);
		console.log("document.cookie (visível no cliente):", document.cookie);
		console.log(
			"sessionStorage[dashboard-state]:",
			sessionStorage.getItem("dashboard-state"),
		);
		console.groupEnd();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// Log de estado das queries críticas: captura o momento exato em que
	// currentUserLoading ou participantsLoading mudam, incluindo o estado
	// completo de todas as queries no cache.
	useEffect(() => {
		console.group("[DashboardClient][QUERY-STATE]");
		console.log(
			"currentUserLoading:",
			currentUserLoading,
			"| participantsLoading:",
			participantsLoading,
		);
		console.log("currentUserError:", currentUserError?.message ?? null);
		console.log("participantsError:", participantsError?.message ?? null);
		console.log(
			"currentUser:",
			currentUser
				? `cpf=${currentUser.cpf} active=${currentUser.active}`
				: null,
		);
		console.log(
			"participantsResponse:",
			participantsResponse
				? `total_rows=${participantsResponse.meta?.total_rows} items=${participantsResponse.data?.length}`
				: null,
		);
		const allQueries = queryClient.getQueryCache().getAll();
		if (allQueries.length === 0) {
			console.warn(
				"[DashboardClient][QUERY-STATE] ⚠️ QueryCache VAZIO — nenhuma query registrada!",
			);
		} else {
			allQueries.forEach((q) => {
				const icon =
					q.state.fetchStatus === "fetching"
						? "⏳"
						: q.state.status === "success"
							? "✅"
							: q.state.status === "error"
								? "❌"
								: "⬜";
				console.log(
					`  ${icon} [${JSON.stringify(q.queryKey).substring(0, 80)}]`,
					`status=${q.state.status}`,
					`fetchStatus=${q.state.fetchStatus}`,
					`observers=${q.getObserversCount()}`,
				);
			});
		}
		console.groupEnd();
	}, [
		currentUserLoading,
		participantsLoading,
		currentUserError,
		participantsError,
		currentUser,
		participantsResponse,
		queryClient,
	]);

	// ─── FIM DIAGNÓSTICO ───────────────────────────────────────────────────────

	/**
	 * Handle authentication errors
	 */
	useEffect(() => {
		// Handle errors from queries
		if (dashboardError && dashboardError.message === "Unauthorized") {
			router.push("/login");
			return;
		}
		if (participantsError && participantsError.message === "Unauthorized") {
			router.push("/login");
			return;
		}
	}, [dashboardError, participantsError, router]);

	/**
	 * Handle overview filter changes
	 * TanStack Query refetch automaticamente quando overviewFilters muda
	 */
	const handleOverviewFilterChange = useCallback(
		(newFilters: DashboardFilterValues) => {
			setOverviewFilters(newFilters);
		},
		[],
	);

	/**
	 * Handle professional filter changes
	 * TanStack Query refetch automaticamente quando professionalFilters muda
	 */
	const handleProfessionalFilterChange = useCallback(
		(newFilters: ParticipantFilters) => {
			setProfessionalFilters(newFilters);
			setProfessionalPage(1); // Reset to page 1
		},
		[],
	);

	/**
	 * Handle professional page change
	 * TanStack Query refetch automaticamente quando professionalPage muda
	 */
	const handleProfessionalPageChange = useCallback((page: number) => {
		setProfessionalPage(page);
	}, []);

	/**
	 * Handle sort change
	 * Atualiza sortBy e sortOrder, reseta para página 1
	 */
	const handleSortChange = useCallback(
		(newSortBy: string, newSortOrder: SortOrder) => {
			setSortBy(newSortBy);
			setSortOrder(newSortOrder);
			setProfessionalPage(1); // Reset to page 1 when sorting changes
		},
		[],
	);

	/**
	 * Handle refresh with cache bypass (for Overview tab)
	 */
	const handleOverviewRefresh = useCallback(() => {
		// Invalidate TanStack Query cache to force refetch
		queryClient.invalidateQueries({ queryKey: ["dashboardV2"] });
		setBypassCacheDashboardTimestamp(Date.now());
	}, [queryClient]);

	/**
	 * Handle refresh with cache bypass (for Acordo de Resultados tab)
	 */
	const handleAcordoRefresh = useCallback(() => {
		queryClient.invalidateQueries({ queryKey: ["acordoResultados"] });
		setBypassCacheAcordoTimestamp(Date.now());
	}, [queryClient]);

	/**
	 * Handle refresh with cache bypass (for Professional tab)
	 */
	const handleProfessionalRefresh = useCallback(() => {
		// Só participantes: as opções dos filtros são lazy e NÃO devem ser
		// recalculadas aqui (invalidar "filterFieldOptions" re-dispara todas as
		// APIs de filtro de uma vez). O timestamp novo já força o refetch de
		// participantsV2 via queryKey.
		queryClient.invalidateQueries({ queryKey: ["participantsV2"] });
		setBypassCacheParticipantsTimestamp(Date.now());
	}, [queryClient]);

	const handleRowClick = useCallback((idMembroFamilia: string) => {
		setDetailIdStack([idMembroFamilia]);
	}, []);

	const handleNavigateDetail = useCallback((idMembroFamilia: string) => {
		setDetailIdStack((prev) =>
			prev.length > 0 && prev[prev.length - 1] === idMembroFamilia
				? prev
				: [...prev, idMembroFamilia],
		);
	}, []);

	// Volta um perfil na pilha (seta "voltar" / botão de erro).
	const handleBackDetail = useCallback(() => {
		setDetailIdStack((prev) => prev.slice(0, -1));
	}, []);

	// Fecha o modal inteiro (X / Esc / clique fora): limpa a pilha.
	const handleCloseDetail = useCallback(() => {
		setDetailIdStack([]);
	}, []);

	/**
	 * Handle download all filtered participants as CSV via server-side streaming,
	 * com feedback de progresso contínuo ao usuário.
	 *
	 * Fluxo:
	 * 1. Mostra "Aguardando servidor..." enquanto o backend processa (fase silenciosa)
	 * 2. Assim que o primeiro byte chega, calibra bytes/linha com dados reais do chunk
	 * 3. Lê o stream chunk a chunk via ReadableStream, acumulando em um Uint8Array
	 * 4. Ao final, cria o Blob e dispara o download
	 *
	 * O progresso é calculado com base em bytes_por_linha medido no primeiro chunk real,
	 * eliminando a dependência de constantes empíricas fixas.
	 */
	const handleDownloadParticipants = useCallback(() => {
		const timestamp = new Date().toISOString().split("T")[0];
		const filterCount = Object.keys(professionalFilters).filter(
			(k) => k !== "bypass_cache",
		).length;
		const filename = `participantes_${timestamp}_${filterCount}filters.csv`;

		return streamCsvDownload(
			() =>
				apiService.exportParticipants({
					...professionalFilters,
					...(sortBy && { sort_by: sortBy, sort_order: sortOrder }),
				}),
			"csv-download",
			filename,
		);
	}, [professionalFilters, sortBy, sortOrder]);

	/**
	 * Baixa os eventos de busca ativa dos participantes filtrados como CSV
	 * (1 linha por evento). Mesmo fluxo de streaming do download de
	 * participantes.
	 */
	const handleDownloadBuscaAtiva = useCallback(() => {
		const timestamp = new Date().toISOString().split("T")[0];
		const filename = `busca_ativa_${timestamp}.csv`;

		return streamCsvDownload(
			() =>
				apiService.exportBuscaAtiva({
					...professionalFilters,
					...(sortBy && { sort_by: sortBy, sort_order: sortOrder }),
				}),
			"busca-ativa-download",
			filename,
		);
	}, [professionalFilters, sortBy, sortOrder]);

	/**
	 * Show loading screen while critical data is loading.
	 * Dashboard é lazy (carrega apenas quando a aba é acessada), então não
	 * bloqueia o load inicial.
	 */
	const isInitialLoading = currentUserLoading || participantsLoading;

	// Watchdog de diagnóstico: se o load inicial travar (loader infinito sem
	// chamadas na rede), loga o estado das duas queries críticas para confirmar
	// o cenário em produção. Não interfere no fluxo — só observa.
	useEffect(() => {
		if (!isInitialLoading) return;
		const timer = window.setTimeout(() => {
			const currentUserState = queryClient.getQueryState(["currentUser"]);
			const participantsStates = queryClient
				.getQueryCache()
				.findAll({ queryKey: ["participantsV2"] })
				.map((q) => ({
					status: q.state.status,
					fetchStatus: q.state.fetchStatus,
				}));
			console.warn("[DashboardClient] load inicial ainda pendente após 10s:", {
				currentUser: currentUserState && {
					status: currentUserState.status,
					fetchStatus: currentUserState.fetchStatus,
				},
				participants: participantsStates,
			});
		}, 10_000);
		return () => window.clearTimeout(timer);
	}, [isInitialLoading, queryClient]);

	// Falha crítica no load inicial: se as queries ERRORAREM (5xx/rede), sem
	// este tratamento a página renderiza "Nenhuma pessoa encontrada" como se
	// não houvesse dados. Só mostramos a tela de erro quando não há nenhum
	// dado anterior (placeholderData/cache) para exibir.
	const hasFatalInitialError =
		!isInitialLoading &&
		!!(currentUserError || participantsError) &&
		!currentUser &&
		!participantsResponse;

	if (hasFatalInitialError) {
		if (currentUserError) {
			console.error(
				"[DashboardClient] currentUser query error:",
				currentUserError,
			);
		}
		if (participantsError) {
			console.error(
				"[DashboardClient] participants query error:",
				participantsError,
			);
		}
		return (
			<div className="min-h-screen bg-background flex items-center justify-center">
				<div className="text-center max-w-md px-6">
					<AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
					<p className="text-lg font-semibold">
						Não foi possível carregar o painel
					</p>
					<p className="text-sm text-muted-foreground mt-2">
						Ocorreu um erro ao buscar seus dados. Verifique sua conexão e tente
						novamente.
					</p>
					<Button className="mt-6" onClick={() => window.location.reload()}>
						<RefreshCw className="h-4 w-4 mr-2" />
						Tentar novamente
					</Button>
				</div>
			</div>
		);
	}

	if (isInitialLoading) {
		return (
			<div className="min-h-screen bg-background flex items-center justify-center">
				<div className="text-center max-w-md px-6">
					<Loader2 className="h-12 w-12 animate-spin text-primary mx-auto mb-4" />
					<p className="text-lg font-semibold">
						{participantsLoading
							? "Carregando participantes..."
							: "Verificando suas permissões..."}
					</p>
					<p className="text-sm text-muted-foreground mt-2">
						{participantsLoading
							? "Buscando a listagem de participantes na base de dados."
							: "Confirmando seu acesso às secretarias antes de abrir o painel."}
					</p>
				</div>
			</div>
		);
	}

	return (
		<div className="min-h-screen bg-background flex flex-col">
			{!termsAccepted && <TermsDialog onAccept={handleTermsAccept} />}
			<DashboardHeader userInfo={userInfo} />

			<main className="container mx-auto px-6 py-8 flex-1">
				{canSeeSmeNotice && <SmeFrozenNotice className="mb-6" />}
				<Tabs
					value={activeTab}
					onValueChange={(value) => {
						// OTIMIZAÇÃO: Usar startTransition para tornar a troca de abas não-bloqueante
						startTransition(() => {
							setActiveTab(
								value as "overview" | "acordo" | "professional" | "mapas",
							);
						});
					}}
					className="w-full"
				>
					<TabsList
						className={`grid w-full ${canViewDashboard ? "grid-cols-4" : "grid-cols-1"} mb-8 h-auto p-1 bg-muted rounded-md`}
					>
						{canViewDashboard && (
							<TabsTrigger
								value="overview"
								className="rounded-sm px-3 py-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm font-medium transition-all"
							>
								<BarChart3 className="h-4 w-4 mr-2" />
								Visão Geral
							</TabsTrigger>
						)}
						{canViewDashboard && (
							<TabsTrigger
								value="acordo"
								className="rounded-sm px-3 py-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm font-medium transition-all"
							>
								<Target className="h-4 w-4 mr-2" />
								Acordo de Resultados
							</TabsTrigger>
						)}
						{canViewDashboard && (
							<TabsTrigger
								value="mapas"
								className="rounded-sm px-3 py-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm font-medium transition-all"
							>
								<Activity className="h-4 w-4 mr-2" />
								Monitoramento
							</TabsTrigger>
						)}
						<TabsTrigger
							value="professional"
							className="rounded-sm px-3 py-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm font-medium transition-all"
						>
							<Search className="h-4 w-4 mr-2" />
							Busca Individual
						</TabsTrigger>
					</TabsList>

					{canViewDashboard && activeTab === "overview" && (
						<TabsContent value="overview" className="mt-6">
							<OverviewTab
								data={dashboardResponse?.data || null}
								filters={overviewFilters}
								onFilterChange={handleOverviewFilterChange}
								onRefresh={handleOverviewRefresh}
								loading={dashboardFetching}
							/>
						</TabsContent>
					)}

					{canViewDashboard && activeTab === "acordo" && (
						<TabsContent value="acordo" className="mt-6">
							<AcordoResultadosTab
								data={acordoResponse?.data || null}
								loading={acordoFetching}
								onRefresh={handleAcordoRefresh}
							/>
						</TabsContent>
					)}

					{canViewDashboard && activeTab === "mapas" && (
						<TabsContent value="mapas" className="mt-6">
							<MonitoramentoTab />
						</TabsContent>
					)}

					{activeTab === "professional" && (
						<TabsContent value="professional" className="mt-6">
							<ProfessionalTab
								data={participantsResponse?.data || []}
								meta={participantsResponse?.meta || null}
								filters={professionalFilters}
								onFilterChange={handleProfessionalFilterChange}
								onPageChange={handleProfessionalPageChange}
								onRowClick={handleRowClick}
								onCloseDetail={handleCloseDetail}
								onBackDetail={handleBackDetail}
								onNavigateDetail={handleNavigateDetail}
								selectedParticipant={selectedParticipant}
								detailLoading={detailLoading}
								detailError={!!detailError}
								detailOpen={detailIdStack.length > 0}
								canGoBack={detailIdStack.length > 1}
								onRefresh={handleProfessionalRefresh}
								onDownload={handleDownloadParticipants}
								onDownloadBuscaAtiva={handleDownloadBuscaAtiva}
								loading={participantsFetching}
								pageSize={PAGE_SIZE}
								sortBy={sortBy}
								sortOrder={sortOrder}
								onSortChange={handleSortChange}
								isSuperAdmin={currentUser?.is_super_admin || false}
								secretariasAcesso={currentUser?.secretarias_acesso || []}
								userId={userInfo?.sub ?? undefined}
								geospatialLayers={geospatialLayers}
								geospatialLoading={geospatialFetching}
								geospatialFilters={geospatialFilters}
								onGeospatialMapOpen={setGeospatialMapOpen}
								onGeospatialFilterChange={setGeospatialFilters}
							/>
						</TabsContent>
					)}
				</Tabs>
			</main>

			<Footer />
		</div>
	);
}
