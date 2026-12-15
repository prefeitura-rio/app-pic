// ============================================================================
// BACKEND RESPONSE TYPES (matching src/api/v1/schemas.py)
// ============================================================================

import type { Feature, FeatureCollection, Geometry } from "geojson";

export interface PaginationMeta {
	page: number;
	page_size: number;
	total_rows: number;
	total_pages: number;
	cache_hit: boolean;
	profiling?: Record<string, unknown> | null; // Dados de profiling do backend (formato livre, uso apenas em debug)
	can_view_dashboard?: boolean; // Indica se o usuário pode visualizar a aba Dashboard
}

export interface PaginatedResponse<T> {
	data: T[];
	meta: PaginationMeta;
	filters?: SmartFilterOptions; // Opções de filtros dinâmicas baseadas nos dados filtrados
}

/** V2 listagem — sem filters inline */
export interface PaginatedResponseV2<T> {
	data: T[];
	meta: PaginationMeta;
}

// ============================================================================
// PARTICIPANT TYPES
// ============================================================================

/**
 * Item individual da lista de protocolos do participante
 */
export interface ProtocoloListagemItem {
	id?: string;
	secretaria?: string;
	descricao?: string;
	status?: string;
	irregular_indicador?: boolean;
	protocolo_status_label?: string;
	protocolo_motivo?: ProtocoloMotivo; // array de strings com os motivos de irregularidade, caso existam. Ex: ["Falta de documentação", "Pendência de atualização"]
}

/** Métricas de 240 dias de uma campanha de disparos de WhatsApp */
export interface DisparoMetadados {
	total_ultimos_240d?: number | null;
	entregues_240d?: number | null;
	falhas_240d?: number | null;
}

/** Um disparo (campanha) de WhatsApp do participante */
export interface Disparo {
	campanha?: string | null;
	data?: string | null; // ISO date (YYYY-MM-DD)
	datahora?: string | null; // ISO datetime
	secretaria?: string | null; // SMS | SMAS | SME | PGM
	status?: string | null; // ENTREGUE | RESPONDIDO | LIDO | FALHOU | SEM_RETORNO | ENVIADO
	indicador_falha?: boolean | null;
	metadados?: DisparoMetadados | null;
}

/** Unidade de saúde (clínica da família/equipe) da busca ativa SMS */
export interface BuscaAtivaUnidadeSMS {
	nome?: string | null;
	regional?: string | null;
	equipe_nome?: string | null;
}

/** Equipamento de assistência social (CRAS/CAS) da busca ativa SMAS */
export interface BuscaAtivaUnidadeSMAS {
	nome?: string | null;
	regional?: string | null;
}

/** Unidade de educação da busca ativa SME (nome = escola, regional = CRE) */
export interface BuscaAtivaUnidadeSME {
	id?: string | null;
	id_unico?: string | null;
	nome?: string | null;
	regional?: string | null;
	source?: string | null;
}

/** Unidade responsável pela busca ativa (sms/smas/sme) */
export interface BuscaAtivaUnidadeReferenciada {
	sms?: BuscaAtivaUnidadeSMS | null;
	smas?: BuscaAtivaUnidadeSMAS | null;
	sme?: BuscaAtivaUnidadeSME | null;
}

/** Um evento de busca ativa do participante (endpoint_busca_ativa) */
export interface BuscaAtivaEvento {
	id_busca_ativa?: string | null;
	fonte?: string | null; // SMS | SMAS | SME
	data?: string | null; // ISO date (YYYY-MM-DD)
	sms_tipo_publico?: string | null; // apenas SMS (não exibido)
	smas_tipo?: string[] | null; // apenas SMAS (ex.: ["Por telefone"])
	smas_familia_localizada_indicador?: boolean | null; // apenas SMAS
	smas_protocolo_violado?: string[] | null; // apenas SMAS
	smas_motivo_nao_localizada?: string[] | null; // apenas SMAS
	sme_canal?: string | null; // apenas SME (ex.: "ligacao")
	sme_modalidade?: string | null; // apenas SME (ex.: "REMOTO")
	sme_resultado?: string | null; // apenas SME (ex.: "nao_localizado")
	sme_contato_resultado?: string | null; // apenas SME (ex.: "atendeu")
	sme_quem_atendeu?: string | null; // apenas SME (ex.: "mae")
	sme_colaborou?: boolean | null; // apenas SME
	sme_em_fila_indicador?: boolean | null; // apenas SME
	sme_protocolo_id?: string | null; // apenas SME
	sme_protocolo_status?: string | null; // apenas SME (ex.: "irregular")
	processed_at?: string | null; // ISO datetime
	unidade_referenciada?: BuscaAtivaUnidadeReferenciada | null;
}

/** Metadados de uma página de eventos de busca ativa */
export interface BuscaAtivaPageMeta {
	offset: number;
	limit: number;
	has_more: boolean;
}

/** Resposta paginada da rota GET /api/v2/participants/{id}/busca-ativa */
export interface BuscaAtivaPageResponse {
	data: BuscaAtivaEvento[];
	meta: BuscaAtivaPageMeta;
}

/** Contagem de disparos por status (seção de disparos do dashboard) */
export interface DisparoStatusDistribuicao {
	status?: string | null;
	total?: number | null;
}

/** Resumo de uma campanha/jornada na seção de disparos do dashboard */
export interface DisparoJornadaResumo {
	jornada?: string | null;
	participantes?: number | null;
	entregues_240d?: number | null;
	falhas_240d?: number | null;
	taxa_falha?: number | null;
	status_distribuicao?: DisparoStatusDistribuicao[] | null;
}

/** Métricas agregadas de disparos de WhatsApp (snapshot 240d) do dashboard */
export interface DisparosDashboard {
	alcancados: number;
	cobertura_percentual: number | null;
	total_240d: number;
	entregues_240d: number;
	falhas_240d: number;
	taxa_entrega: number;
	taxa_falha: number;
	engajados: number;
	taxa_engajamento: number;
	entregues_status: number;
	falhas_status: number;
	sem_confirmacao: number;
	status_total: number;
	status_distribuicao: DisparoStatusDistribuicao[];
	por_jornada: DisparoJornadaResumo[];
}

/** Totais de busca ativa (Visão Geral) */
export interface BuscaAtivaTotais {
	buscas: number;
	participantes: number;
}

/** Série mensal de busca ativa por fonte (SMS/SMAS/SME) */
export interface BuscaAtivaPontoMensal {
	mes: string;
	mes_label: string;
	smas: number;
	sms: number;
	sme: number;
	total: number;
}

/** Resultado SMAS por mês, quebrado por desfecho */
export interface BuscaAtivaDesfechoMensal {
	mes: string;
	mes_label: string;
	desfecho: string;
	total: number;
}

/** Distribuição por categoria (tipo SMAS / público SMS) */
export interface BuscaAtivaCategoria {
	categoria: string;
	total: number;
}

/** Seção "Busca Ativa" da Visão Geral */
export interface BuscaAtivaDashboard {
	totais: BuscaAtivaTotais;
	evolucao_mensal: BuscaAtivaPontoMensal[];
	smas_desfecho_mensal: BuscaAtivaDesfechoMensal[];
	sme_desfecho_mensal: BuscaAtivaDesfechoMensal[];
	smas_tipos: BuscaAtivaCategoria[];
	sms_publicos: BuscaAtivaCategoria[];
	sme_resultados: BuscaAtivaCategoria[];
	sme_canais: BuscaAtivaCategoria[];
	sme_contato_resultados: BuscaAtivaCategoria[];
}

export interface EnderecoSMS {
	endereco?: string;
	complemento?: string;
	bairro?: string;
	regiao_administrativa?: string;
	subprefeitura?: string;
	longitude?: number | null;
	latitude?: number | null;
}

/** Filho (criança) vinculado a uma gestante/puérpera via `id_membro_familia_mae` */
export interface CriancaVinculo {
	id_membro_familia?: string | null;
	nome?: string | null;
}

export interface Participante {
	// Identificação
	cpf?: string;
	id_membro_familia?: string;
	id_familia?: string;
	nome?: string;
	sexo?: string;

	// Dados demográficos
	nascimento_data?: string; // ISO date string
	idade?: number;
	raca?: string;
	endereco?: string;
	complemento?: string;
	endereco_sms?: EnderecoSMS;
	telefone_1_ddd?: string;
	telefone_1_numero?: string;
	telefone_2_ddd?: string;
	telefone_2_numero?: string;
	subprefeitura?: string;
	regiao_administrativa?: string;
	bairro?: string;
	latitude?: number;
	longitude?: number;

	// Programa
	grupo?: string;
	cohort?: string; // ISO date string
	has_bolsa_familia?: boolean;
	has_cartao_pic?: boolean;
	status?: string;
	status_inativo_motivo?: string;

	// Protocolos - Lista detalhada (NOVO)
	protocolo_listagem?: ProtocoloListagemItem[];

	// Disparos de WhatsApp (campanhas HSM)
	disparos?: Disparo[] | null;

	// Eventos de busca ativa (SMS/SMAS) — primeira página (20) embutida
	busca_ativa?: BuscaAtivaEvento[] | null;

	// Vínculo familiar (mãe/filhos). `id_membro_familia_mae` e o período no
	// grupo de gestante/puérpera vêm direto da linha; `nome_mae`/`criancas`
	// são resolvidos no backend (best-effort) e omitidos quando irresolvíveis.
	id_membro_familia_mae?: string | null;
	data_inicio_grupo_mae?: string | null; // ISO date (YYYY-MM-DD)
	data_final_grupo_mae?: string | null; // ISO date (YYYY-MM-DD)
	nome_mae?: string | null;
	criancas?: CriancaVinculo[] | null;

	// Protocolos - Contadores gerais
	total_protocolos?: number;
	total_protocolos_irregular?: number; // RENOMEADO de total_protocolos_violados
	total_protocolos_atencao?: number; // NOVO
	total_protocolos_regular?: number; // NOVO
	total_fracao?: string;

	// Protocolos - Assistência Social
	assistencia_protocolos_total?: number;
	assistencia_protocolos_irregular?: number; // RENOMEADO de assistencia_protocolos_violados
	assistencia_protocolos_atencao?: number; // NOVO
	assistencia_protocolos_regular?: number; // NOVO
	assistencia_fracao?: string;

	// Protocolos - Educação
	educacao_protocolos_total?: number;
	educacao_protocolos_irregular?: number; // RENOMEADO de educacao_protocolos_violados
	educacao_protocolos_atencao?: number; // NOVO
	educacao_protocolos_regular?: number; // NOVO
	educacao_fracao?: string;

	// Protocolos - Saúde
	saude_protocolos_total?: number;
	saude_protocolos_irregular?: number; // RENOMEADO de saude_protocolos_violados
	saude_protocolos_atencao?: number; // NOVO
	saude_protocolos_regular?: number; // NOVO
	saude_fracao?: string;

	// Situação
	situacao?: string;

	// Equipamentos - SMAS
	id_cras?: string;
	nome_cras?: string;
	id_cas?: string;
	nome_cas?: string;
	source_cras?: string; // "rmi" (fonte original) | "geo" (fallback geolocalização) | null

	// Equipamentos - SME
	id_escola?: string;
	nome_escola?: string;
	id_cre?: string;
	nome_cre?: string;
	source_escola?: string; // "rmi" (fonte original) | "geo" (fallback geolocalização) | null

	// Equipamentos - SMS
	id_ap?: string;
	nome_ap?: string;
	id_clinica_familia?: string;
	nome_clinica_familia?: string;
	source_clinica_familia?: string; // "rmi" (fonte original) | "geo" (fallback geolocalização) | null
	has_cobertura_clinica_familia?: boolean;
	id_equipe_familia?: string;
	nome_equipe_familia?: string;
	source_equipe_familia?: string; // "rmi" (fonte original) | "geo" (fallback geolocalização) | null
	equipe_familia?: string;
	has_cobertura_equipe_familia?: boolean;
}

/** V2 listagem enxuta — 14 campos, sem protocolo_listagem */
export interface ParticipanteListItem {
	id_familia?: string;
	id_membro_familia?: string;
	nome?: string;
	cpf?: string;
	grupo?: string;
	bairro?: string;
	idade?: number;
	status?: string;
	situacao?: string;
	total_fracao?: string;
	assistencia_fracao?: string;
	educacao_fracao?: string;
	saude_fracao?: string;
	total_protocolos_irregular?: number;
	has_cartao_pic?: boolean | null;
	has_busca_ativa?: boolean | null; // enriquecido app-side (eventos em endpoint_busca_ativa)
}

/** V2 detalhe — response do GET /api/v2/participants/{id_membro_familia} */
export interface ParticipantDetailResponse {
	data: Participante;
}

/** V2 dashboard — response do GET /api/v2/dashboard */
export interface DashboardV2Response {
	data: Dashboard;
	can_view_dashboard: boolean;
}

/** Resumo de regularidade por status (Acordo de Resultados) */
export interface AcordoStatusResumo {
	total: number;
	regulares: number;
	irregulares: number;
	percentual_regular: number;
	percentual_irregular: number;
}

/** Distribuição genérica por categoria (raça, grupo, RA) */
export interface AcordoDistribuicaoPublico {
	categoria: string;
	total: number;
}

/** Métricas do Acordo de Resultados 2026 — GET /api/v2/acordo-resultados */
export interface AcordoResultados {
	total_participantes: number;
	ativos: AcordoStatusResumo;
	inativos: AcordoStatusResumo;
	protocolos: ProtocoloIndicador[];
	evolucao_mensal: ResultadoProgramaPoint[];
	motivos_saida: DistribuicaoMotivoSaida[];
	distribuicao_raca: AcordoDistribuicaoPublico[];
	distribuicao_grupo: AcordoDistribuicaoPublico[];
	distribuicao_ra: AcordoDistribuicaoPublico[];
	distribuicao_cartao_pic: AcordoDistribuicaoPublico[];
	distribuicao_bolsa_familia: AcordoDistribuicaoPublico[];
	meta_regularidade: number;
	meta_referencia_regularidade: number;
}

/** Response do GET /api/v2/acordo-resultados */
export interface AcordoResultadosResponse {
	data: AcordoResultados;
	can_view_acordo: boolean;
}

export interface ProtocoloDetalhes {
	cpf?: string;
	id_membro_familia?: string;
	id_familia?: string;
	nome?: string;
	grupo?: string;
	protocolo_id?: string;
	protocolo_secretaria?: string;
	protocolo_descricao?: string;
	protocolo_level?: string;
	protocolo_status?: string;
	protocolo_irregular?: boolean; // RENOMEADO de protocolo_violado
	protocolo_data_referencia_particicao?: string; // ISO date string
	protocolo_status_label?: string;
}

// ============================================================================
// FILTER OPTION TYPES (matching SmartFilterOptions schema)
// ============================================================================

export interface FilterOptionItem {
	id: string;
	label: string;
}

export type FilterFieldKey =
	| "bairros"
	| "subprefeituras"
	| "regioes_administrativas"
	| "grupos"
	| "cohorts"
	| "status_list"
	| "situacoes"
	| "racas"
	| "cres"
	| "aps"
	| "cas_list"
	| "cras"
	| "escolas"
	| "clinicas"
	| "equipes_familia"
	| "protocolo_descricoes"
	| "protocolo_status_list"
	| "bolsa_familia"
	| "protocolo_secretarias"
	| "busca_ativa"
	| "disparo_jornadas"
	| "disparo_status_list";

export interface FilterFieldOptionsResponse {
	field: string;
	options: FilterOptionItem[];
}

export interface SmartFilterOptions {
	// Filtros de participantes
	bairros: FilterOptionItem[];
	subprefeituras: FilterOptionItem[];
	regioes_administrativas: FilterOptionItem[];
	grupos: FilterOptionItem[];
	cohorts: FilterOptionItem[];
	status_list: FilterOptionItem[];
	situacoes: FilterOptionItem[];
	cres: FilterOptionItem[];
	aps: FilterOptionItem[];
	cas_list: FilterOptionItem[];
	cras: FilterOptionItem[];
	escolas: FilterOptionItem[];
	clinicas: FilterOptionItem[];
	equipes_familia: FilterOptionItem[];
	racas: FilterOptionItem[];
	protocolo_descricoes: FilterOptionItem[]; // Descrições de protocolos
	protocolo_status_list: FilterOptionItem[]; // Status de protocolos
	bolsa_familia: FilterOptionItem[]; // Opções de Bolsa Família (dinâmicas)
	protocolo_secretarias: FilterOptionItem[]; // Secretarias de protocolo (dinâmicas)

	// Filtros geoespaciais
	tipos_camada: FilterOptionItem[];
	categorias: FilterOptionItem[];
	regionais: FilterOptionItem[];
	nomes: FilterOptionItem[];

	// Filtros de usuários (admin)
	ocupacoes: FilterOptionItem[];
	secretarias: FilterOptionItem[];
	status_ativo: FilterOptionItem[];
	permissions: FilterOptionItem[];
	secretarias_acesso_list: FilterOptionItem[];
}

// ============================================================================
// DASHBOARD TYPES
// ============================================================================

/**
 * Indicador individual de um protocolo (card)
 */
export interface ProtocoloIndicador {
	protocolo_id: string; // "sms_vacinacao_pentavalente"
	protocolo_descricao: string; // "Vacinação Pentavalente"
	protocolo_secretaria: string; // "SMS", "SME", "SMAS"
	numerador: number; // Quantos estão regulares
	denominador: number; // Total aplicável
	percentual_regular: number; // (numerador/denominador) * 100
	percentual_irregular: number; // 100 - percentual_regular
}

/**
 * Ponto de evolução temporal do programa (gráfico de linha)
 */
export interface ResultadoProgramaPoint {
	mes: string; // "2025-12"
	mes_label: string; // "Dez/25"
	todos: number; // % completude geral
	saude: number; // % completude SMS
	educacao: number; // % completude SME
	assistencia: number; // % completude SMAS
}

/**
 * Distribuição por safra (gráfico de barras)
 */
export interface DistribuicaoSafra {
	safra?: string;
	total_participantes?: number;
	total_ativos?: number;
	total_inativos?: number;
}

/**
 * Motivo de saída do programa (gráfico pizza)
 */
export interface DistribuicaoMotivoSaida {
	motivo?: string;
	total?: number;
}

/**
 * Distribuição por tempo de irregularidade (histograma)
 */
export interface DistribuicaoTempoIrregularidade {
	faixa: string; // "0-30", "31-60", "61-90", "90+"
	faixa_label: string; // "0-30 dias", "31-60 dias", etc.
	count: number; // Quantidade de participantes na faixa
	percentual: number; // Percentual do total
}

/**
 * Tempo médio de irregularidade por secretaria (cards)
 */
export interface TempoMedioIrregularidade {
	secretaria: string; // "geral", "smas", "sme", "sms"
	secretaria_label: string; // "Geral", "Assistência Social", "Educação", "Saúde"
	tempo_medio_dias: number; // Tempo médio em dias
	total_irregulares: number; // Quantidade de participantes irregulares
}

/**
 * Tempo médio de irregularidade por protocolo (ranking horizontal)
 */
export interface TempoMedioIrregularidadeProtocolo {
	protocolo_id: string; // ex.: "sms_visitas_domiciliares_infantil"
	protocolo_descricao: string; // Label legível no gráfico
	protocolo_secretaria: string; // "SMAS", "SME" ou "SMS" (cor da barra)
	tempo_medio_dias: number; // Tempo médio de irregularidade em dias
	total_irregulares: number; // Quantidade total de irregularidades do protocolo
	total_irregulares_abertos: number; // Quantidade ainda em aberto
}

/**
 * Ponto de taxa de resolução mensal (gráfico de linha)
 */
export interface TaxaResolucaoMensalPoint {
	mes: string; // "2025-12"
	mes_label: string; // "Dez/25"
	todos: number; // % resolução geral
	saude: number; // % resolução SMS
	educacao: number; // % resolução SME
	assistencia: number; // % resolução SMAS
}

/**
 * Modelo principal do Dashboard
 * Todos os valores são calculados no backend e prontos para exibição
 */
export interface Dashboard {
	// =========================================================================
	// SEÇÃO 1: INDICADORES PRINCIPAIS (3 cards)
	// =========================================================================
	total_participantes: number; // Total de participantes (denominador)
	total_regulares: number; // Participantes com TODOS protocolos regulares
	total_irregulares: number; // Participantes com ALGUM protocolo irregular
	percentual_regular: number; // (total_regulares / total_participantes) * 100
	percentual_irregular: number; // (total_irregulares / total_participantes) * 100

	// =========================================================================
	// SEÇÃO 2: INDICADORES POR PROTOCOLO (cards individuais)
	// =========================================================================
	protocolos: ProtocoloIndicador[];

	// =========================================================================
	// SEÇÃO 3: RESULTADO DO PROGRAMA (gráfico de linha)
	// =========================================================================
	resultado_programa: ResultadoProgramaPoint[];

	// =========================================================================
	// SEÇÃO 4: DISTRIBUIÇÃO POR SAFRA (gráfico de barras)
	// =========================================================================
	distribuicao_por_safra: DistribuicaoSafra[];

	// =========================================================================
	// SEÇÃO 5: MOTIVOS DE SAÍDA (gráfico pizza)
	// =========================================================================
	distribuicao_motivo_saida: DistribuicaoMotivoSaida[];

	// =========================================================================
	// SEÇÃO 6: TEMPO DE IRREGULARIDADE (cards + histograma + ranking por protocolo)
	// =========================================================================
	tempo_medio_irregularidade: TempoMedioIrregularidade[];
	distribuicao_tempo_irregularidade: DistribuicaoTempoIrregularidade[];
	tempo_medio_irregularidade_protocolo: TempoMedioIrregularidadeProtocolo[];

	// =========================================================================
	// SEÇÃO 7: TAXA DE RESOLUÇÃO MENSAL (gráfico de linha)
	// =========================================================================
	taxa_resolucao_mensal: TaxaResolucaoMensalPoint[];

	// =========================================================================
	// SEÇÃO 8: DISPAROS WHATSAPP (snapshot últimos 240 dias)
	// =========================================================================
	disparos?: DisparosDashboard | null;

	// =========================================================================
	// SEÇÃO 9: BUSCA ATIVA (Visão Geral)
	// =========================================================================
	busca_ativa?: BuscaAtivaDashboard | null;

	// =========================================================================
	// METADADOS
	// =========================================================================
	data_atualizacao?: string;
}

// ============================================================================
// FILTER EQUIPMENT & REGIONAL TYPES
// ============================================================================

export interface FiltroEquipamento {
	id?: string;
	nome?: string;
	tipo?: string;
	secretaria?: string;
	id_regional?: string;
	cep?: string;
	bairro?: string;
	data_atualizacao?: string; // ISO datetime string
}

export interface FiltroRegional {
	id?: string;
	nome?: string;
	tipo?: string;
	secretaria?: string;
	bairros?: string[];
	data_atualizacao?: string; // ISO datetime string
}

// ============================================================================
// FRONTEND-SPECIFIC TYPES
// ============================================================================

/**
 * Active filters for the dashboard/overview tab
 * Todos os filtros suportam multi-select
 */
export interface DashboardFilters {
	subprefeitura?: string | string[]; // Multi-select
	regiao_administrativa?: string | string[]; // Multi-select
	bairro?: string | string[]; // Multi-select
	cre?: string | string[]; // Multi-select
	ap?: string | string[]; // Multi-select
	cas?: string | string[]; // Multi-select
	cras?: string | string[]; // Multi-select
	escola?: string | string[]; // Multi-select
	clinica?: string | string[]; // Multi-select
	equipe_familia?: string | string[]; // Multi-select
	unidade_saude?: string | string[]; // Multi-select
	equipe_saude?: string | string[]; // Multi-select
	safra?: string | string[]; // Multi-select
	grupo?: string | string[]; // Multi-select
	status?: string | string[]; // Multi-select
	situacao?: string | string[]; // Multi-select
	has_bolsa_familia?: boolean; // Filtro booleano
	bypass_cache?: boolean;
	protocolo_descricao?: string | string[]; // Filtro por descrição do protocolo (multi-select)
	protocolo_status?: string | string[]; // Filtro por status do protocolo (multi-select)
}

/**
 * Active filters for the professional/participant search tab
 * Todos os filtros suportam multi-select
 */
export interface ParticipantFilters {
	subprefeitura?: string | string[]; // Multi-select
	regiao_administrativa?: string | string[]; // Multi-select
	bairro?: string | string[]; // Multi-select
	cre?: string | string[]; // Multi-select
	ap?: string | string[]; // Multi-select
	cas?: string | string[]; // Multi-select
	cras?: string | string[]; // Multi-select
	escola?: string | string[]; // Multi-select
	clinica?: string | string[]; // Multi-select
	equipe_familia?: string | string[]; // Multi-select
	safra?: string | string[]; // Multi-select
	grupo?: string | string[]; // Multi-select
	status?: string | string[]; // Multi-select
	situacao?: string | string[]; // Multi-select
	has_bolsa_familia?: boolean; // Filtro booleano
	raca?: string | string[]; // Multi-select
	search?: string; // CPF or name search
	bypass_cache?: boolean;
	protocolo_descricao?: string | string[]; // Filtro por descrição do protocolo (multi-select)
	protocolo_status?: string | string[]; // Filtro por status do protocolo (multi-select)
	protocolo_secretaria?: string; // Filtro por secretaria do protocolo (SME, SMAS, SMS)
	busca_ativa?: string | string[]; // Filtro por busca ativa (SMAS, SMS, SME — multi-select)
	cartao_pic_status?: string; // Filtro por status do cartão PIC (retirado|nao_retirou|sem_direito)
	disparo_jornada?: string | string[]; // Filtro por campanha de disparo WhatsApp (multi-select)
	disparo_status?: string | string[]; // Filtro por status do disparo (multi-select; exige campanha)
	sort_by?: string; // Coluna para ordenação
	sort_order?: SortOrder; // Direção da ordenação (asc/desc)
}

/**
 * Filtros específicos do Dashboard (Visão Geral)
 * Mapeados para as colunas da tabela de dashboard pré-agregada
 * Todos os filtros suportam multi-select
 */
export interface DashboardFilterValues {
	grupo?: string | string[]; // pic_grupo (multi-select)
	cohort?: string | string[]; // pic_cohort (safra) (multi-select)
	status?: string | string[]; // pic_status (multi-select)
	secretaria?: string; // secretaria (SMAS, SME, SMS) (single-select apenas)
	subprefeitura?: string | string[]; // subprefeitura (multi-select)
	regiao_administrativa?: string | string[]; // regiao_administrativa (multi-select)
	bairro?: string | string[]; // bairro (multi-select)
	cre?: string | string[]; // id_cre (multi-select)
	ap?: string | string[]; // id_ap (multi-select)
	cas?: string | string[]; // id_cas (multi-select)
	cras?: string | string[]; // id_cras (multi-select)
	escola?: string | string[]; // id_escola (multi-select)
	unidade_saude?: string | string[]; // id_clinica_familia (multi-select)
	equipe_saude?: string | string[]; // id_equipe_familia (multi-select)
	has_bolsa_familia?: boolean; // filtro booleano
}

/**
 * Pagination state for frontend tables
 */
export interface PaginationState {
	currentPage: number;
	pageSize: number;
	totalRows: number;
	totalPages: number;
}

/**
 * Sort state for tables
 */
export type SortOrder = "asc" | "desc";

export interface SortState {
	sortBy: string | null;
	sortOrder: SortOrder;
}

// ============================================================================
// UTILITY TYPES
// ============================================================================

/**
 * Generic API error response
 */
export interface ApiError {
	detail: string;
	status?: number;
}

/**
 * Loading state for async operations
 */
export type LoadingState = "idle" | "loading" | "success" | "error";

// ============================================================================
// ADMIN / GOVERNANCE TYPES
// ============================================================================

/**
 * ID with name for UI display
 */
export interface IdWithName {
	id: string;
	nome: string;
}

/**
 * Unidade (tipo de equipamento) atribuível a um usuário.
 * Chaves do endpoint lazy GET /admin/available-ids/{unit_type}.
 */
export type UnitType =
	| "cras"
	| "escolas"
	| "cres"
	| "aps"
	| "cas"
	| "clinicas"
	| "equipes_familia";

/**
 * User access record (from /admin/users endpoint)
 */
export interface UserAccessRecord {
	cpf: string;
	email?: string | null;
	nome?: string | null;
	ocupacao?: string | null;
	secretaria?: string | null;
	is_admin: boolean;
	is_super_admin: boolean;
	general_view?: boolean;
	permission?: string | null;

	id_cras_list?: IdWithName[] | null;
	id_escola_list?: IdWithName[] | null;
	id_cre_list?: IdWithName[] | null;
	id_ap_list?: IdWithName[] | null;
	id_cas_list?: IdWithName[] | null;
	id_clinica_familia_list?: IdWithName[] | null;
	id_equipe_familia_list?: IdWithName[] | null;

	secretarias_acesso: string[];

	active: boolean;
	notes?: string | null;
	created_by: string;
	created_at: string; // ISO datetime string
	updated_by?: string | null;
	updated_at?: string | null;
}

/**
 * Create user request payload
 */
export interface CreateUserRequest {
	cpf: string;
	email?: string | null;
	nome?: string | null;
	ocupacao?: string | null;
	secretaria?: string | null;
	is_admin?: boolean;
	is_super_admin?: boolean;
	general_view?: boolean;

	id_cras_list?: IdWithName[] | null;
	id_escola_list?: IdWithName[] | null;
	id_cre_list?: IdWithName[] | null;
	id_ap_list?: IdWithName[] | null;
	id_cas_list?: IdWithName[] | null;
	id_clinica_familia_list?: IdWithName[] | null;
	id_equipe_familia_list?: IdWithName[] | null;

	secretarias_acesso?: string[] | null;

	notes?: string | null;
	active?: boolean; // Backend UpsertUserRequest aceita `active` tanto na criação quanto na atualização
	is_update?: boolean; // Indica se é uma atualização intencional (vs criação)
}

/**
 * Update user request payload
 */
export interface UpdateUserRequest {
	email?: string | null;
	nome?: string | null;
	ocupacao?: string | null;
	secretaria?: string | null;
	is_admin?: boolean | null;
	is_super_admin?: boolean | null;
	general_view?: boolean;

	id_cras_list?: IdWithName[] | null;
	id_escola_list?: IdWithName[] | null;
	id_cre_list?: IdWithName[] | null;
	id_ap_list?: IdWithName[] | null;
	id_cas_list?: IdWithName[] | null;
	id_clinica_familia_list?: IdWithName[] | null;
	id_equipe_familia_list?: IdWithName[] | null;

	secretarias_acesso?: string[] | null;

	notes?: string | null;
	active?: boolean | null;
	is_update?: boolean; // Indica se é uma atualização intencional (vs criação)
}

// ============================================================================
// BATCH IMPORT TYPES
// ============================================================================

/**
 * Error for a specific row during batch import
 */
export interface BatchImportError {
	row: number;
	cpf?: string | null;
	error: string;
}

/**
 * Imported user with status
 */
export interface ImportedUser {
	cpf: string;
	nome?: string | null;
	email?: string | null;
	ocupacao?: string | null;
	secretaria?: string | null;
	status: "new" | "exists" | "error";
	error_message?: string | null;

	// Permissões existentes (preenchido apenas para status="exists")
	is_admin?: boolean | null;
	id_cras_list?: IdWithName[] | null;
	id_escola_list?: IdWithName[] | null;
	id_cre_list?: IdWithName[] | null;
	id_ap_list?: IdWithName[] | null;
	id_cas_list?: IdWithName[] | null;
	id_clinica_familia_list?: IdWithName[] | null;
	secretarias_acesso?: string[] | null;
}

/**
 * Result of batch import operation
 */
export interface BatchImportResult {
	total: number;
	imported: number;
	skipped: number;
	errors: BatchImportError[];
	imported_users: ImportedUser[];
}

/**
 * User data for batch permissions update
 */
export interface BatchUserData {
	cpf: string;
	nome?: string | null;
	email?: string | null;
	ocupacao?: string | null;
	secretaria?: string | null;
}

/**
 * Request for batch permissions update
 */
export interface BatchPermissionsRequest {
	users: BatchUserData[];
	is_admin?: boolean;
	id_cras_list?: IdWithName[] | null;
	id_escola_list?: IdWithName[] | null;
	id_cre_list?: IdWithName[] | null;
	id_ap_list?: IdWithName[] | null;
	id_cas_list?: IdWithName[] | null;
	id_clinica_familia_list?: IdWithName[] | null;
	id_equipe_familia_list?: IdWithName[] | null;
	secretarias_acesso?: string[] | null;
}

// ============================================================================
// GEOSPATIAL TYPES
// ============================================================================

/**
 * Camada geoespacial para visualização em mapas
 * Representa equipamentos públicos ou divisões administrativas com geometrias
 */
export interface GeospatialLayer {
	tipo_camada?: string | null; // "equipamento", "divisao_administrativa", etc
	tipo_geometria?: string | null; // "POINT", "POLYGON", "MULTIPOLYGON", etc
	categoria?: string | null; // "escola", "cras", "clinica", "ap", "cre", "bairro", etc
	id?: string | null; // Identificador único do item
	id_unico?: string | null; // Identificador único alternativo
	nome?: string | null; // Nome do equipamento/área
	geometry_geojson?: string | null; // GeoJSON da geometria (convertido de GEOGRAPHY)
	regional?: string | null; // Regional (CRE, AP, CAS)
	bairro?: string | null;
	regiao_administrativa?: string | null;
	subprefeitura?: string | null;
	metadata?: string | null; // JSON string com metadados adicionais
}

/**
 * Filtros aplicáveis às camadas geoespaciais (V2). Cada valor é enviado ao
 * backend como string única (multi-selects são combinados com ",") ou,
 * por compatibilidade com estado persistido antigo, como array de strings.
 */
export interface GeospatialFilters {
	tipo_camada?: string | string[];
	categoria?: string | string[];
	regional?: string | string[];
	bairro?: string | string[];
	regiao_administrativa?: string | string[];
	subprefeitura?: string | string[];
	nome?: string | string[];
	[key: string]: string | string[] | undefined;
}

/**
 * Opções de filtros disponíveis para camadas geoespaciais (V2)
 */
export interface GeospatialFilterOptions {
	tipos_camada: FilterOptionItem[];
	categorias: FilterOptionItem[];
	regionais: FilterOptionItem[];
	bairros: FilterOptionItem[];
	regioes_administrativas: FilterOptionItem[];
	subprefeituras: FilterOptionItem[];
	nomes: FilterOptionItem[];
}

/**
 * Resposta do endpoint de camadas geoespaciais V2
 */
export interface GeospatialLayersResponse {
	data: GeospatialLayer[];
}

/**
 * Resposta do endpoint de vocabulário de filtros geoespaciais V2
 */
export type GeospatialFilterVocabularyResponse = GeospatialFilterOptions;

/**
 * Resposta do endpoint de opções de filtro geoespacial por campo (lazy, per-field)
 * Espelha FilterFieldOptionsResponse dos participantes.
 */
export interface GeospatialFilterFieldOptionsResponse {
	field: string;
	options: FilterOptionItem[];
}

/**
 * POC — Visualização Geográfica (aba "Mapas").
 * Limites oficiais de bairros vindos do datario (GET /api/v2/geospatial/bairros).
 */
export interface BairroFeatureProperties {
	id_bairro: string;
	nome: string;
	nome_regiao_administrativa: string;
}

export type BairroFeature = Feature<Geometry, BairroFeatureProperties>;

export type BairrosGeoJSONResponse = FeatureCollection<
	Geometry,
	BairroFeatureProperties
>;

/**
 * Visualização Geográfica — regularidade por camada territorial
 * (GET /api/v2/geospatial/regularidade?camada=bairro|ra).
 */
export type CamadaTerritorial = "bairro" | "ra" | "cas" | "cre" | "ap";

export interface RegiaoRegularidadeProperties {
	id?: string | null; // id oficial da região (id_bairro ou id_regiao_administrativa)
	nome: string;
	nome_regiao_administrativa?: string | null; // apenas na camada "bairro"
	total_participantes?: number | null;
	total_regulares?: number | null; // Regular + Atenção (mesma métrica do dashboard)
	total_irregulares?: number | null;
	taxa_regularidade?: number | null; // 0-100; null = sem dados
	// True/False quando há recorte (turma) ativo: a região pertence ou não à
	// turma; null/undefined sem recorte (sem destaque "fora da turma").
	in_turma?: boolean | null;
}

export type RegiaoRegularidadeFeature = Feature<
	Geometry,
	RegiaoRegularidadeProperties
>;

export interface RegiaoRegularidadeMeta {
	camada: CamadaTerritorial;
	total_regioes: number;
	regioes_com_dados: number;
	regioes_sem_dados: number;
	agregados_sem_geometria: string[];
}

export type RegiaoRegularidadeResponse = FeatureCollection<
	Geometry,
	RegiaoRegularidadeProperties
> & {
	meta: RegiaoRegularidadeMeta;
};

/**
 * Detalhes da região clicada (fase 3j): métrica geral + protocolos da região.
 * GET /api/v2/geospatial/regiao/detalhes
 */
export interface RegiaoRegularidadeResumo {
	total_participantes: number;
	total_regulares: number;
	total_irregulares: number;
	taxa_regularidade: number | null;
}

export interface RegiaoProtocoloMetrica extends RegiaoRegularidadeResumo {
	protocolo_id: string;
	protocolo_secretaria: string | null;
	protocolo_descricao: string | null;
}

export interface RegiaoDetalhesResponse {
	camada: CamadaTerritorial;
	regiao: string;
	geral: RegiaoRegularidadeResumo | null;
	/** Métrica do protocolo selecionado em TODAS as regiões (média geral, 3k). */
	protocolo_geral: RegiaoRegularidadeResumo | null;
	protocolos: RegiaoProtocoloMetrica[];
}

/**
 * Turmas de acompanhamento (CompStat Social) — GET/POST/DELETE /api/v2/monitoring/turmas.
 * Regiões sempre por `id`; `nome` é rótulo (resolvido pela geometria no read).
 */
export interface RegiaoTurma {
	id: string;
	nome: string;
}

export interface TurmaAcompanhamento {
	id: number;
	nome: string;
	camada: CamadaTerritorial;
	regioes: RegiaoTurma[];
	/** Ids que não existem mais na camada atual (deriva territorial). */
	regioes_ausentes: RegiaoTurma[];
	grupos: string[];
	status: string[];
	/** Meses de ingresso ("YYYY-MM-DD"), opcional (vazio = todos). */
	cohortes: string[];
	created_by: string;
	created_by_nome: string | null;
	created_at: string;
	updated_at: string;
}

export interface TurmaListResponse {
	turmas: TurmaAcompanhamento[];
}

export interface TurmaCreateRequest {
	nome: string;
	camada?: CamadaTerritorial;
	regioes: RegiaoTurma[];
	grupos?: string[];
	status?: string[];
	cohortes?: string[];
}

/**
 * Acompanhamento semanal (evolução temporal do grupo) — GET /api/v2/monitoring/*
 */
export interface MonitoringMeta {
	latest_week_start: string | null;
	latest_snapshot_date: string | null;
	latest_is_partial: boolean;
	available_weeks: string[];
	missing_weeks: string[];
	/** Início da janela estável: primeira semana da sequência contínua mais recente. */
	window_start: string | null;
	weeks_count: number;
	has_data: boolean;
}

/** Métrica do protocolo dentro de um status (Ativo/Inativo) numa semana. */
export interface MonitoringStatusSlice {
	total: number;
	regular: number;
	atencao: number;
	regular_total: number;
	irregular: number;
}

export interface MonitoringProtocolPoint {
	week_start: string;
	snapshot_date: string | null;
	total: number;
	nao_aplica: number;
	regular: number;
	atencao: number;
	regular_total: number;
	nao_priorizado: number;
	irregular: number;
	outros: number;
	regular_pct: number | null;
	irregular_pct: number | null;
	by_status: Record<string, MonitoringStatusSlice>;
}

export interface MonitoringProtocolOption {
	id: string;
	descricao: string | null;
	secretaria: string | null;
}

export interface MonitoringSeriesResponse {
	can_view_monitoring: boolean;
	protocolo: MonitoringProtocolOption | null;
	meta: MonitoringMeta;
	series: MonitoringProtocolPoint[];
}

/**
 * Filtro de protocolo do mapa (GET /api/v2/geospatial/protocolos).
 */
export interface ProtocoloOption {
	protocolo_id: string;
	protocolo_secretaria?: string | null;
	protocolo_descricao?: string | null;
}

export interface ProtocolosResponse {
	protocolos: ProtocoloOption[];
}

/**
 * Error for a specific CPF during batch permissions update
 */
export interface BatchPermissionsError {
	cpf: string;
	error: string;
}

/**
 * Result of batch permissions operation
 */
export interface BatchPermissionsResult {
	total: number;
	updated: number;
	errors: BatchPermissionsError[];
}

/**
 * Imported user with local edits (for frontend state)
 * Extends ImportedUser but adds 'done' status for post-permission assignment
 */
export interface ImportedUserWithEdits {
	cpf: string;
	nome?: string | null;
	email?: string | null;
	ocupacao?: string | null;
	secretaria?: string | null;
	status: "new" | "exists" | "error" | "done";
	error_message?: string | null;
	edited?: {
		nome?: string;
		ocupacao?: string;
		secretaria?: string;
	};

	// Permissões existentes (preenchido apenas para status="exists")
	is_admin?: boolean | null;
	is_super_admin?: boolean | null;
	id_cras_list?: IdWithName[] | null;
	id_escola_list?: IdWithName[] | null;
	id_cre_list?: IdWithName[] | null;
	id_ap_list?: IdWithName[] | null;
	id_cas_list?: IdWithName[] | null;
	id_clinica_familia_list?: IdWithName[] | null;
	secretarias_acesso?: string[] | null;
}

// ============================================================================
// Motivos de irregularidades
// ============================================================================
export interface ProtocoloMotivoDetalhe {
	fonte: string;
	data_particao?: string;
}

export interface ProtocoloMotivo {
	motivos: string[];
	detalhes: Record<string, ProtocoloMotivoDetalhe>;
}

// ============================================================================
// DEBUG (super admin only) — dados brutos de origem BigQuery
// ============================================================================

/** Metadados de uma fonte de dados que alimentou um protocolo (rastreamento) */
export interface DebugProtocoloMetadata {
	id_origem?: string;
	dados?: string; // JSON stringificado, parseado sob demanda no viewer
	tabela_bq?: string;
	dbt_model_path?: string;
	dbt_model_type?: string;
	updated_at?: string;
	dados_schema?: unknown;
}

export interface DebugProtocoloRegrasNegocio {
	publico_alvo?: string;
	regular?: string;
	irregular?: string;
	atencao?: string;
	nao_aplica?: string;
}

export interface DebugProtocolo {
	protocolo_id?: string;
	protocolo_descricao?: string;
	protocolo_status?: string;
	protocolo_status_label?: string;
	protocolo_secretaria?: string;
	protocolo_level?: string;
	metadata?: DebugProtocoloMetadata[];
	regras_negocio?: DebugProtocoloRegrasNegocio;
}

/**
 * Participante retornado pelo endpoint de debug. Os campos abaixo são os
 * consumidos pela página de debug; o restante vem bruto do BigQuery sem
 * schema fixo (por isso a index signature).
 */
export interface DebugParticipant {
	nome?: string;
	cpf?: string;
	id_membro_familia?: string;
	nascimento_data?: string;
	pic_grupo?: string;
	pic_cohort?: string;
	pic_status?: string;
	pic_fase_atual?: string;
	protocolos?: DebugProtocolo[];
	[key: string]: unknown;
}
