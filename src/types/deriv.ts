/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ConnectionStatus = 'CONNECTED' | 'DISCONNECTED' | 'RECONNECTING';

export type FailureCause =
  | 'NONE'
  | 'NETWORK_FAILURE'
  | 'INVALID_ENDPOINT'
  | 'BROWSER_RESTRICTION'
  | 'API_RESPONSE_ERROR';

export interface ConnectionDiagnostics {
  endpoint: string;
  connectionState: ConnectionStatus;
  lastSuccessfulConnectionTime: string | null;
  lastMessageReceivedTime: string | null;
  lastMessageType: string | null;
  lastReceivedApiResponse: string | null;
  activeMarketCount: number;
  selectedSymbol: string | null;
  lastErrorMessage: string | null;
  lastCloseCode: number | null;
  lastCloseReason: string | null;
  reconnectAttempts: number;
  failureCause: FailureCause;
}

export interface DerivSymbol {
  symbol: string;
  display_name: string;
  market: string;
  market_display_name: string;
  submarket: string;
  submarket_display_name: string;
  exchange_is_open: 0 | 1;
  is_trading_suspended: 0 | 1;
  pip: number;
}

export interface DerivContract {
  contract_category: string;
  contract_category_display: string;
  contract_type: string;
  contract_display: string;
  sentiment?: string;
  barriers?: number;
  expiry_type?: string;
  barrier?: string;
  high_barrier?: string;
  low_barrier?: string;
  min_contract_duration?: string;
  max_contract_duration?: string;
  default_stake?: number;
}

export interface ContractsForData {
  available: DerivContract[];
  spot?: number;
  hit_count?: number;
}

export interface DerivTick {
  ask?: number;
  bid?: number;
  epoch: number;
  id: string;
  pip_size: number;
  quote: number;
  display_quote?: string;
  symbol: string;
}

export interface DerivHistory {
  prices: number[];
  display_prices?: string[];
  times: number[];
  pip_size: number;
}

export interface DerivAPIError {
  code: string;
  message: string;
}

export interface ActiveSymbolsResponse {
  active_symbols?: DerivSymbol[];
  msg_type: 'active_symbols';
  req_id?: number;
  error?: DerivAPIError;
}

export interface ContractsForResponse {
  contracts_for?: ContractsForData;
  msg_type: 'contracts_for';
  req_id?: number;
  error?: DerivAPIError;
}

export interface HistoryResponse {
  history?: {
    prices: number[];
    times: number[];
  };
  pip_size?: number;
  msg_type: 'history';
  req_id?: number;
  error?: DerivAPIError;
}

export interface TickResponse {
  tick?: DerivTick;
  subscription?: {
    id: string;
  };
  msg_type: 'tick';
  req_id?: number;
  error?: DerivAPIError;
}

export interface PingResponse {
  ping?: string;
  msg_type: 'ping';
  req_id?: number;
}

export type SubscriptionStatus = 'IDLE' | 'SUBSCRIBING' | 'ACTIVE' | 'ERROR';

export interface TickStreamStatus {
  status: SubscriptionStatus;
  subscribedSymbol: string | null;
  lastTickTimestamp: number | null;
  lastTickEpoch?: number | null;
  tickAgeSeconds: number | null;
  ticksReceivedCount: number;
  duplicateTicksBlocked?: number;
  sequenceGapsDetected?: number;
  lastError: string | null;
}

export interface ProposalContractDetails {
  ask_price: number;
  date_expiry: number;
  date_start: number;
  display_value?: string;
  id: string;
  longcode: string;
  payout: number;
  spot: number;
  spot_time: number;
  contract_details?: {
    barrier?: string;
    [key: string]: unknown;
  };
}

export interface ProposalResponse {
  proposal?: ProposalContractDetails;
  msg_type: 'proposal';
  req_id?: number;
  error?: DerivAPIError;
}
