/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ActiveSymbolsResponse,
  ConnectionDiagnostics,
  ConnectionStatus,
  ContractsForData,
  ContractsForResponse,
  DerivAPIError,
  DerivHistory,
  DerivSymbol,
  DerivTick,
  FailureCause,
  HistoryResponse,
  PingResponse,
  ProposalContractDetails,
  ProposalResponse,
  SubscriptionStatus,
  TickResponse,
  TickStreamStatus,
} from '../types/deriv';
import { formatQuoteExact, normalizePipSize } from '../analysis/digitExtraction';

export const DERIV_PUBLIC_ENDPOINT = 'wss://api.derivws.com/trading/v1/options/ws/public';

export type StatusListener = (status: ConnectionStatus) => void;
export type ErrorListener = (error: DerivAPIError | null) => void;
export type PingListener = (latencyMs: number) => void;
export type TickListener = (tick: DerivTick) => void;
export type DiagnosticsListener = (diagnostics: ConnectionDiagnostics) => void;
export type SubscriptionStatusListener = (status: TickStreamStatus) => void;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timeoutId: ReturnType<typeof setTimeout>;
  reqPayload: Record<string, unknown>;
}

export class DerivWebSocketService {
  private ws: WebSocket | null = null;
  private readonly endpoint: string = DERIV_PUBLIC_ENDPOINT;
  private status: ConnectionStatus = 'DISCONNECTED';
  private reqIdCounter = 1;
  private pendingRequests: Map<number, PendingRequest> = new Map();
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private reconnectTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private pingIntervalId: ReturnType<typeof setInterval> | null = null;
  private lastPingSentAt = 0;
  private activeSubscriptionId: string | null = null;
  private activeTickSymbol: string | null = null;
  private isIntentionallyClosed = false;

  // Coordinated single + multi-market subscription registry (prevents duplicate Deriv subscriptions)
  private symbolSubRegistry: Map<
    string,
    {
      subId: string | null;
      usedByMain: boolean;
      usedByScanner: boolean;
      lastEpoch: number;
    }
  > = new Map();
  private desiredScannerSymbols: string[] = [];

  // Diagnostics tracking state
  private lastSuccessfulConnectionTime: string | null = null;
  private lastMessageReceivedTime: string | null = null;
  private lastMessageType: string | null = null;
  private lastReceivedApiResponse: string | null = null;
  private activeMarketCount = 0;
  private selectedSymbol: string | null = null;
  private lastErrorMessage: string | null = null;
  private lastCloseCode: number | null = null;
  private lastCloseReason: string | null = null;
  private failureCause: FailureCause = 'NONE';

  // Listeners
  private tickListeners: Set<TickListener> = new Set();
  private scannerTickListeners: Set<TickListener> = new Set();
  private statusListeners: Set<StatusListener> = new Set();
  private errorListeners: Set<ErrorListener> = new Set();
  private pingListeners: Set<PingListener> = new Set();
  private diagnosticsListeners: Set<DiagnosticsListener> = new Set();
  private subscriptionStatusListeners: Set<SubscriptionStatusListener> = new Set();

  // Tick Stream & Subscription Status Tracking
  private subscriptionStatus: SubscriptionStatus = 'IDLE';
  private lastTickTimestamp: number | null = null;
  private lastMainTickEpoch = 0;
  private ticksReceivedCount = 0;
  private duplicateTicksBlocked = 0;
  private sequenceGapsDetected = 0;
  private subscriptionError: string | null = null;

  public getEndpoint(): string {
    return this.endpoint;
  }

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public getActiveTickSymbol(): string | null {
    return this.activeTickSymbol;
  }

  public getTickStreamStatus(): TickStreamStatus {
    const ageSeconds = this.lastTickTimestamp
      ? Math.max(0, Math.round((Date.now() - this.lastTickTimestamp) / 1000))
      : null;

    return {
      status: this.subscriptionStatus,
      subscribedSymbol: this.activeTickSymbol,
      lastTickTimestamp: this.lastTickTimestamp,
      lastTickEpoch: this.lastMainTickEpoch || null,
      tickAgeSeconds: ageSeconds,
      ticksReceivedCount: this.ticksReceivedCount,
      duplicateTicksBlocked: this.duplicateTicksBlocked,
      sequenceGapsDetected: this.sequenceGapsDetected,
      lastError: this.subscriptionError,
    };
  }

  public emitSubscriptionStatus(): void {
    const streamStatus = this.getTickStreamStatus();
    this.subscriptionStatusListeners.forEach((l) => {
      try {
        l(streamStatus);
      } catch (err) {
        console.error('Subscription listener error:', err);
      }
    });
  }

  public onSubscriptionStatusChange(listener: SubscriptionStatusListener): () => void {
    this.subscriptionStatusListeners.add(listener);
    listener(this.getTickStreamStatus());
    return () => this.subscriptionStatusListeners.delete(listener);
  }

  public setSelectedSymbol(sym: string | null): void {
    this.selectedSymbol = sym;
    this.emitDiagnostics();
  }

  public getDiagnostics(): ConnectionDiagnostics {
    return {
      endpoint: this.endpoint,
      connectionState: this.status,
      lastSuccessfulConnectionTime: this.lastSuccessfulConnectionTime,
      lastMessageReceivedTime: this.lastMessageReceivedTime,
      lastMessageType: this.lastMessageType,
      lastReceivedApiResponse: this.lastReceivedApiResponse,
      activeMarketCount: this.activeMarketCount,
      selectedSymbol: this.selectedSymbol,
      lastErrorMessage: this.lastErrorMessage,
      lastCloseCode: this.lastCloseCode,
      lastCloseReason: this.lastCloseReason,
      reconnectAttempts: this.reconnectAttempts,
      failureCause: this.failureCause,
    };
  }

  private emitDiagnostics(): void {
    const diag = this.getDiagnostics();
    this.diagnosticsListeners.forEach((l) => {
      try {
        l(diag);
      } catch (err) {
        console.error('Diagnostics listener error:', err);
      }
    });
  }

  public onDiagnostics(listener: DiagnosticsListener): () => void {
    this.diagnosticsListeners.add(listener);
    listener(this.getDiagnostics());
    return () => this.diagnosticsListeners.delete(listener);
  }

  public onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  public onError(listener: ErrorListener): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  public onPing(listener: PingListener): () => void {
    this.pingListeners.add(listener);
    return () => this.pingListeners.delete(listener);
  }

  public addTickListener(listener: TickListener): () => void {
    this.tickListeners.add(listener);
    return () => this.tickListeners.delete(listener);
  }

  public addScannerTickListener(listener: TickListener): () => void {
    this.scannerTickListeners.add(listener);
    return () => this.scannerTickListeners.delete(listener);
  }

  public getScannerSubscribedSymbols(): string[] {
    const out: string[] = [];
    this.symbolSubRegistry.forEach((entry, sym) => {
      if (entry.usedByScanner) out.push(sym);
    });
    return out;
  }

  private setStatus(newStatus: ConnectionStatus): void {
    if (this.status !== newStatus) {
      this.status = newStatus;
      this.statusListeners.forEach((l) => l(newStatus));
      this.emitDiagnostics();
    }
  }

  private notifyError(err: DerivAPIError | null, cause: FailureCause = 'API_RESPONSE_ERROR'): void {
    this.lastErrorMessage = err ? `${err.code}: ${err.message}` : null;
    this.failureCause = err ? cause : 'NONE';
    this.errorListeners.forEach((l) => l(err));
    this.emitDiagnostics();
  }

  /**
   * Connect to the official Deriv public WebSocket endpoint.
   * Guarantees only one active connection instance at a time.
   */
  public connect(): void {
    // Prevent duplicate connections while OPEN or CONNECTING
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.isIntentionallyClosed = false;
    this.setStatus('RECONNECTING');

    try {
      this.ws = new WebSocket(this.endpoint);

      this.ws.onopen = () => {
        // Only mark CONNECTED strictly on onopen
        this.reconnectAttempts = 0;
        this.lastSuccessfulConnectionTime = new Date().toISOString();
        this.failureCause = 'NONE';
        this.lastCloseCode = null;
        this.lastCloseReason = null;
        this.setStatus('CONNECTED');
        this.notifyError(null, 'NONE');
        this.startHeartbeat();

        // Immediately test ping per specification
        this.sendPing();

        // Clear stale WS subscription IDs after socket drop before restoring streams
        this.symbolSubRegistry.forEach((entry) => {
          entry.subId = null;
        });

        // Resubscribe if active symbol was set prior to disconnect
        if (this.activeTickSymbol) {
          const sym = this.activeTickSymbol;
          this.activeTickSymbol = null;
          this.subscribeTicks(sym).catch((err) => {
            console.error('Failed to resubscribe after reconnect:', err);
          });
        }

        // Automatically recover multi-market scanner streams if scanner was actively monitoring
        if (this.desiredScannerSymbols.length > 0) {
          const symsToRestore = [...this.desiredScannerSymbols];
          this.subscribeScannerTicks(symsToRestore).catch((err) => {
            console.error('Failed to recover scanner tick streams after reconnect:', err);
          });
        }
      };

      this.ws.onmessage = (event: MessageEvent) => {
        this.handleMessage(event.data);
      };

      this.ws.onerror = (ev) => {
        console.warn('Deriv WebSocket onerror event:', ev);
        // Onerror in browser WebSocket doesn't contain message text; check navigator.onLine
        const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
        const cause: FailureCause = isOffline ? 'NETWORK_FAILURE' : 'BROWSER_RESTRICTION';
        this.notifyError(
          {
            code: isOffline ? 'NETWORK_OFFLINE' : 'WS_CONNECTION_ERROR',
            message: isOffline
              ? 'Your browser is currently offline. Check your network connection.'
              : `Cannot reach Deriv WebSocket endpoint (${this.endpoint}). Verify network / firewall access.`,
          },
          cause
        );
      };

      this.ws.onclose = (ev: CloseEvent) => {
        this.stopHeartbeat();
        this.cleanupPendingRequests(`WebSocket closed (code: ${ev.code}, reason: "${ev.reason || 'none'}")`);

        this.lastCloseCode = ev.code;
        this.lastCloseReason = ev.reason || (ev.code === 1006 ? 'Abnormal closure (endpoint unreachable or connection dropped)' : 'Normal closure');

        if (!this.isIntentionallyClosed) {
          // Abnormal or unexpected closure
          if (ev.code === 1006) {
            this.failureCause = 'NETWORK_FAILURE';
            this.lastErrorMessage = `Connection closed abnormally (Code 1006). Deriv server unreachable or network drop.`;
          }
          this.setStatus('DISCONNECTED');
          this.scheduleReconnect();
        } else {
          this.setStatus('DISCONNECTED');
          this.emitDiagnostics();
        }
      };
    } catch (err) {
      console.error('Exception constructing WebSocket:', err);
      this.lastErrorMessage = err instanceof Error ? err.message : 'Unknown WebSocket initialization error';
      this.failureCause = 'INVALID_ENDPOINT';
      this.setStatus('DISCONNECTED');
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimeoutId) {
      clearTimeout(this.reconnectTimeoutId);
      this.reconnectTimeoutId = null;
    }

    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.lastErrorMessage = `Max reconnect attempts reached (${this.maxReconnectAttempts}). Please click "Reconnect Now" to retry manually.`;
      this.emitDiagnostics();
      return;
    }

    this.reconnectAttempts++;
    this.setStatus('RECONNECTING');
    const delay = Math.min(1000 * Math.pow(1.5, this.reconnectAttempts), 12000);

    this.reconnectTimeoutId = setTimeout(() => {
      this.connect();
    }, delay);

    this.emitDiagnostics();
  }

  public disconnect(): void {
    this.isIntentionallyClosed = true;
    if (this.reconnectTimeoutId) {
      clearTimeout(this.reconnectTimeoutId);
      this.reconnectTimeoutId = null;
    }
    this.stopHeartbeat();
    void this.unsubscribeScannerTicks();
    void this.unsubscribeTicks();
    this.symbolSubRegistry.clear();

    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      this.ws.close(1000, 'User initiated disconnect');
      this.ws = null;
    }

    this.cleanupPendingRequests('WebSocket disconnected by user.');
    this.setStatus('DISCONNECTED');
  }

  public reconnect(): void {
    this.disconnect();
    this.reconnectAttempts = 0;
    this.failureCause = 'NONE';
    this.lastErrorMessage = null;
    setTimeout(() => {
      this.connect();
    }, 150);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingIntervalId = setInterval(() => {
      this.sendPing();
    }, 25000);
  }

  private stopHeartbeat(): void {
    if (this.pingIntervalId) {
      clearInterval(this.pingIntervalId);
      this.pingIntervalId = null;
    }
  }

  public sendPing(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.lastPingSentAt = Date.now();
      const reqId = this.reqIdCounter++;
      this.ws.send(JSON.stringify({ ping: 1, req_id: reqId }));
    }
  }

  public ensureConnected(timeoutMs = 10000, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('Scan cancelled by user', 'AbortError'));
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        unsub();
        signal?.removeEventListener('abort', onAbort);
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Scan cancelled by user', 'AbortError'));
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Timed out waiting for Deriv WebSocket connection.'));
      }, timeoutMs);

      const unsub = this.onStatusChange((st) => {
        if (settled) return;
        if (st === 'CONNECTED' && this.ws?.readyState === WebSocket.OPEN) {
          settled = true;
          cleanup();
          resolve();
        }
      });

      signal?.addEventListener('abort', onAbort, { once: true });
      this.connect();
    });
  }

  private cleanupPendingRequests(reason: string): void {
    this.pendingRequests.forEach(({ reject, timeoutId }) => {
      clearTimeout(timeoutId);
      reject(new Error(reason));
    });
    this.pendingRequests.clear();
  }

  private sendRequest<T>(
    payload: Record<string, unknown>,
    timeoutMs = 12000,
    signal?: AbortSignal
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Scan cancelled by user', 'AbortError'));
        return;
      }
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`WebSocket is not connected (current state: ${this.status}).`));
        return;
      }

      const reqId = this.reqIdCounter++;
      const messageWithId = { ...payload, req_id: reqId };

      const onAbort = () => {
        if (this.pendingRequests.has(reqId)) {
          this.pendingRequests.delete(reqId);
          clearTimeout(timeoutId);
          reject(new DOMException('Scan cancelled by user', 'AbortError'));
        }
      };

      const timeoutId = setTimeout(() => {
        this.pendingRequests.delete(reqId);
        signal?.removeEventListener('abort', onAbort);
        reject(new Error(`Deriv API request ${JSON.stringify(payload)} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pendingRequests.set(reqId, {
        resolve: (val: unknown) => {
          signal?.removeEventListener('abort', onAbort);
          (resolve as (v: unknown) => void)(val);
        },
        reject: (err?: unknown) => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
        timeoutId,
        reqPayload: payload,
      });

      signal?.addEventListener('abort', onAbort, { once: true });
      this.ws.send(JSON.stringify(messageWithId));
    });
  }

  private handleMessage(raw: string): void {
    try {
      const data = JSON.parse(raw);
      this.lastMessageReceivedTime = new Date().toISOString();
      this.lastMessageType = data.msg_type || (data.ping ? 'ping' : 'unknown');

      // Update summary for diagnostics
      const preview = raw.length > 160 ? raw.substring(0, 160) + '...' : raw;
      this.lastReceivedApiResponse = preview;

      // Heartbeat pong
      if (data.msg_type === 'ping' || data.ping === 'pong') {
        if (this.lastPingSentAt > 0) {
          const latency = Date.now() - this.lastPingSentAt;
          this.pingListeners.forEach((l) => l(latency));
        }
      }

      // Live tick stream
      if (data.msg_type === 'tick' && data.tick) {
        this.processIncomingTick(data.tick as DerivTick, data.subscription?.id);
      }

      // Check for request matching by req_id
      if (data.req_id && this.pendingRequests.has(data.req_id)) {
        const pending = this.pendingRequests.get(data.req_id)!;
        clearTimeout(pending.timeoutId);
        this.pendingRequests.delete(data.req_id);

        if (data.error) {
          this.notifyError(data.error, 'API_RESPONSE_ERROR');
          pending.reject(new Error(data.error.message || `Deriv API Error: ${data.error.code}`));
        } else {
          pending.resolve(data);
        }
      } else if (data.error) {
        this.notifyError(data.error, 'API_RESPONSE_ERROR');
      }

      this.emitDiagnostics();
    } catch (err) {
      console.error('Failed to parse WebSocket message:', err);
    }
  }

  /**
   * Retrieves active symbols from Deriv: {"active_symbols":"brief","req_id":...}
   * Correctly handles Deriv's underlying_symbol and underlying_symbol_name properties.
   */
  public async getActiveSymbols(): Promise<DerivSymbol[]> {
    const res = await this.sendRequest<ActiveSymbolsResponse>({
      active_symbols: 'brief',
    });

    const rawList = res.active_symbols;
    if (!rawList || !Array.isArray(rawList)) {
      throw new Error('Deriv API did not return active symbols array.');
    }

    // Normalize each market item to ensure symbol and display_name are never empty or undefined
    const normalized: DerivSymbol[] = rawList
      .map((raw: any) => {
        const symbol = String(raw.underlying_symbol || raw.symbol || '').trim();
        const displayName = String(raw.underlying_symbol_name || raw.display_name || symbol).trim();
        const market = String(raw.market || 'synthetic_index');

        let marketDisplay = raw.market_display_name || raw.subgroup || raw.market || '';
        if (marketDisplay === 'synthetics' || market === 'synthetic_index') marketDisplay = 'Derived Indices';
        else if (market === 'forex') marketDisplay = 'Forex';
        else if (market === 'cryptocurrency') marketDisplay = 'Cryptocurrencies';
        else if (market === 'commodities') marketDisplay = 'Commodities';

        let submarketDisplay = raw.submarket_display_name || raw.submarket || '';
        if (submarketDisplay === 'random_index') submarketDisplay = 'Continuous Indices';
        else if (submarketDisplay === 'random_daily') submarketDisplay = 'Daily Reset Indices';
        else if (submarketDisplay === 'major_pairs') submarketDisplay = 'Major Pairs';

        let pip = 2;
        if (typeof raw.pip === 'number') {
          pip = raw.pip < 1 && raw.pip > 0 ? Math.max(0, Math.round(-Math.log10(raw.pip))) : raw.pip;
        } else if (typeof raw.pip_size === 'number') {
          pip = raw.pip_size < 1 && raw.pip_size > 0 ? Math.max(0, Math.round(-Math.log10(raw.pip_size))) : raw.pip_size;
        }

        return {
          symbol,
          display_name: displayName,
          market,
          market_display_name: marketDisplay,
          submarket: String(raw.submarket || ''),
          submarket_display_name: submarketDisplay,
          exchange_is_open: raw.exchange_is_open ?? 1,
          is_trading_suspended: raw.is_trading_suspended ?? 0,
          pip,
        };
      })
      .filter((s) => Boolean(s.symbol));

    this.activeMarketCount = normalized.length;
    this.emitDiagnostics();
    return normalized;
  }

  private contractsForCache: Map<string, { timestamp: number; data: ContractsForData }> = new Map();

  /**
   * Retrieves contracts available for a specific market symbol: {"contracts_for":"SYMBOL","req_id":...}
   */
  public async getContractsFor(symbol: string, signal?: AbortSignal): Promise<ContractsForData> {
    const res = await this.sendRequest<ContractsForResponse>(
      {
        contracts_for: symbol,
      },
      12000,
      signal
    );

    if (!res.contracts_for) {
      throw new Error(`Deriv API did not return contracts for market "${symbol}".`);
    }

    this.contractsForCache.set(symbol, { timestamp: Date.now(), data: res.contracts_for });
    return res.contracts_for;
  }

  /**
   * Cached contracts_for lookup (60s TTL) with optional bypassCache & AbortSignal for fresh scans
   */
  public async getContractsForCached(
    symbol: string,
    ttlMs = 60000,
    options?: { bypassCache?: boolean; signal?: AbortSignal }
  ): Promise<ContractsForData> {
    if (!options?.bypassCache) {
      const cached = this.contractsForCache.get(symbol);
      if (cached && Date.now() - cached.timestamp < ttlMs) {
        return cached.data;
      }
    }
    return this.getContractsFor(symbol, options?.signal);
  }

  /**
   * Retrieves genuine historical ticks: {"ticks_history":"SYMBOL","count":100,"end":"latest","style":"ticks","req_id":...}
   */
  public async getTicksHistory(
    symbol: string,
    count = 100,
    signal?: AbortSignal
  ): Promise<DerivHistory> {
    const res = await this.sendRequest<HistoryResponse>(
      {
        ticks_history: symbol,
        count,
        end: 'latest',
        style: 'ticks',
      },
      12000,
      signal
    );

    if (
      !res.history ||
      !Array.isArray(res.history.prices) ||
      !Array.isArray(res.history.times) ||
      res.history.prices.length === 0 ||
      res.history.prices.length !== res.history.times.length
    ) {
      throw new Error(`Failed to retrieve valid tick history for ${symbol}`);
    }

    const cleanPrices: number[] = [];
    const cleanTimes: number[] = [];
    let lastEpoch = -1;
    for (let i = 0; i < res.history.prices.length; i++) {
      const price = Number(res.history.prices[i]);
      const epoch = Number(res.history.times[i]);
      if (Number.isFinite(price) && Number.isFinite(epoch) && epoch > lastEpoch) {
        cleanPrices.push(price);
        cleanTimes.push(epoch);
        lastEpoch = epoch;
      }
    }

    if (cleanPrices.length === 0) {
      throw new Error(`Deriv tick history for ${symbol} contained no valid monotonic quotes`);
    }

    const pipSize = normalizePipSize(res.pip_size);
    return {
      prices: cleanPrices,
      display_prices: cleanPrices.map((p) => formatQuoteExact(p, pipSize)),
      times: cleanTimes,
      pip_size: pipSize,
    };
  }

  private processIncomingTick(rawTick: DerivTick, subscriptionId?: string): void {
    const isMainSymbol = Boolean(this.activeTickSymbol && rawTick.symbol === this.activeTickSymbol);
    const reg = this.symbolSubRegistry.get(rawTick.symbol);

    // Monotonic epoch guard across both main analyzer and scanner registry
    if (typeof rawTick.epoch === 'number') {
      if (isMainSymbol && this.lastMainTickEpoch > 0 && rawTick.epoch <= this.lastMainTickEpoch) {
        this.duplicateTicksBlocked++;
        this.emitSubscriptionStatus();
        return;
      }
      if (reg && reg.lastEpoch > 0 && rawTick.epoch <= reg.lastEpoch) {
        if (isMainSymbol) {
          this.duplicateTicksBlocked++;
          this.emitSubscriptionStatus();
        }
        return;
      }
    }

    if (reg) {
      if (typeof rawTick.epoch === 'number') {
        reg.lastEpoch = rawTick.epoch;
      }
      if (subscriptionId) {
        reg.subId = subscriptionId;
      }
    }

    const safePip = normalizePipSize(rawTick.pip_size);
    const tick: DerivTick = {
      ...rawTick,
      pip_size: safePip,
      display_quote: formatQuoteExact(rawTick.quote, safePip),
    };

    if (isMainSymbol) {
      if (typeof rawTick.epoch === 'number') {
        if (this.lastMainTickEpoch > 0) {
          const gap = rawTick.epoch - this.lastMainTickEpoch;
          const expectedMaxGap = rawTick.symbol.startsWith('1HZ') ? 5 : 10;
          if (gap > expectedMaxGap) {
            this.sequenceGapsDetected++;
          }
        }
        this.lastMainTickEpoch = rawTick.epoch;
      }
      if (subscriptionId) {
        this.activeSubscriptionId = subscriptionId;
      }
      this.lastTickTimestamp = Date.now();
      this.ticksReceivedCount++;
      this.subscriptionStatus = 'ACTIVE';
      this.subscriptionError = null;
      this.emitSubscriptionStatus();
    }

    const isScannerSym = Boolean(reg?.usedByScanner || this.desiredScannerSymbols.includes(rawTick.symbol));
    if (isScannerSym) {
      this.scannerTickListeners.forEach((listener) => {
        try {
          listener(tick);
        } catch (e) {
          console.error('Error in scanner tick listener:', e);
        }
      });
    }

    this.tickListeners.forEach((listener) => {
      try {
        listener(tick);
      } catch (e) {
        console.error('Error in tick listener:', e);
      }
    });
  }

  /**
   * Subscribes to live market ticks for the specified symbol: {"ticks":"SYMBOL","subscribe":1,"req_id":...}
   * Coordinates cleanly with active scanner subscriptions to avoid duplicate Deriv subscriptions.
   */
  public async subscribeTicks(symbol: string): Promise<void> {
    if (this.activeTickSymbol === symbol && (this.activeSubscriptionId || this.subscriptionStatus === 'ACTIVE')) {
      return; // Already actively subscribed
    }

    // Release previous main symbol subscription unless scanner still needs it
    if (this.activeTickSymbol && this.activeTickSymbol !== symbol) {
      await this.unsubscribeTicks();
    }

    this.activeTickSymbol = symbol;
    this.selectedSymbol = symbol;
    this.lastMainTickEpoch = 0;
    this.duplicateTicksBlocked = 0;
    this.sequenceGapsDetected = 0;
    this.ticksReceivedCount = 0;

    const existing = this.symbolSubRegistry.get(symbol);
    if (existing && existing.subId) {
      existing.usedByMain = true;
      this.activeSubscriptionId = existing.subId;
      this.subscriptionStatus = 'ACTIVE';
      this.subscriptionError = null;
      this.emitSubscriptionStatus();
      this.emitDiagnostics();
      return;
    }

    this.symbolSubRegistry.set(symbol, {
      subId: null,
      usedByMain: true,
      usedByScanner: existing?.usedByScanner ?? false,
      lastEpoch: existing?.lastEpoch ?? 0,
    });

    this.subscriptionStatus = 'SUBSCRIBING';
    this.subscriptionError = null;
    this.emitSubscriptionStatus();

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.subscriptionStatus = 'ERROR';
      this.subscriptionError = `WebSocket is in state ${this.status}`;
      this.emitSubscriptionStatus();
      throw new Error(`Cannot subscribe to ticks: WebSocket is in state ${this.status}`);
    }

    const reqId = this.reqIdCounter++;
    const payload = {
      ticks: symbol,
      subscribe: 1,
      req_id: reqId,
    };

    return new Promise((resolve, reject) => {
      let isSettled = false;

      const timeoutId = setTimeout(() => {
        this.pendingRequests.delete(reqId);
        if (!isSettled) {
          isSettled = true;
          if (this.activeTickSymbol === symbol && this.subscriptionStatus === 'ACTIVE') {
            resolve();
          } else {
            this.subscriptionStatus = 'ERROR';
            this.subscriptionError = `Tick subscription for ${symbol} timed out after 15000ms`;
            this.emitSubscriptionStatus();
            reject(new Error(`Tick subscription for ${symbol} timed out after 15000ms`));
          }
        }
      }, 15000);

      this.pendingRequests.set(reqId, {
        resolve: (response: unknown) => {
          if (isSettled) return;
          isSettled = true;
          clearTimeout(timeoutId);

          const res = response as TickResponse;
          if (res.subscription?.id) {
            this.activeSubscriptionId = res.subscription.id;
            const entry = this.symbolSubRegistry.get(symbol);
            if (entry) entry.subId = res.subscription.id;
          }
          if (res.tick) {
            this.processIncomingTick(res.tick, res.subscription?.id);
          } else {
            this.subscriptionStatus = 'ACTIVE';
            this.emitSubscriptionStatus();
          }
          this.emitDiagnostics();
          resolve();
        },
        reject: (err: unknown) => {
          if (isSettled) return;
          isSettled = true;
          clearTimeout(timeoutId);
          this.subscriptionStatus = 'ERROR';
          this.subscriptionError = err instanceof Error ? err.message : String(err);
          this.emitSubscriptionStatus();
          reject(err);
        },
        timeoutId,
        reqPayload: payload,
      });

      this.ws?.send(JSON.stringify(payload));
    });
  }

  /**
   * Subscribes persistently to multiple volatility indices for continuous live scanner monitoring.
   * Reuses any existing main-analyzer subscription cleanly so Deriv never receives duplicate subscribe requests.
   */
  public async subscribeScannerTicks(symbols: string[], signal?: AbortSignal): Promise<string[]> {
    const uniqueSymbols = Array.from(new Set(symbols.filter(Boolean)));
    this.desiredScannerSymbols = uniqueSymbols;
    const desiredSet = new Set(uniqueSymbols);

    // Release any stale scanner-only subscriptions not in the new target list
    for (const [sym, entry] of Array.from(this.symbolSubRegistry.entries())) {
      if (entry.usedByScanner && !desiredSet.has(sym)) {
        entry.usedByScanner = false;
        if (!entry.usedByMain) {
          if (entry.subId && this.ws && this.ws.readyState === WebSocket.OPEN) {
            try {
              this.ws.send(JSON.stringify({ forget: entry.subId }));
            } catch {
              // ignore forget errors
            }
          }
          this.symbolSubRegistry.delete(sym);
        }
      }
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return [];
    }

    const subscribed: string[] = [];
    const batchSize = 3;

    for (let i = 0; i < uniqueSymbols.length; i += batchSize) {
      if (signal?.aborted) {
        throw new DOMException('Scan cancelled by user', 'AbortError');
      }
      const batch = uniqueSymbols.slice(i, i + batchSize);
      await Promise.allSettled(
        batch.map(async (sym) => {
          const existing = this.symbolSubRegistry.get(sym);
          if (existing && existing.subId) {
            existing.usedByScanner = true;
            subscribed.push(sym);
            return;
          }

          this.symbolSubRegistry.set(sym, {
            subId: null,
            usedByMain: existing?.usedByMain ?? sym === this.activeTickSymbol,
            usedByScanner: true,
            lastEpoch: existing?.lastEpoch ?? 0,
          });

          try {
            const res = await this.sendRequest<TickResponse>(
              { ticks: sym, subscribe: 1 },
              8000,
              signal
            );
            const entry = this.symbolSubRegistry.get(sym);
            if (entry) {
              if (!this.desiredScannerSymbols.includes(sym) && !entry.usedByMain) {
                if (res.subscription?.id && this.ws?.readyState === WebSocket.OPEN) {
                  this.ws.send(JSON.stringify({ forget: res.subscription.id }));
                }
                this.symbolSubRegistry.delete(sym);
                return;
              }
              if (res.subscription?.id) {
                entry.subId = res.subscription.id;
              }
            }
            if (res.tick) {
              this.processIncomingTick(res.tick, res.subscription?.id);
            }
            subscribed.push(sym);
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              throw err;
            }
            // Fallback: if market already subscribed error arrived, recover cleanly
            const entry = this.symbolSubRegistry.get(sym);
            if (entry && !entry.usedByMain && !entry.subId) {
              entry.usedByScanner = false;
              this.symbolSubRegistry.delete(sym);
            }
          }
        })
      );
    }

    this.emitDiagnostics();
    return subscribed;
  }

  /**
   * Unsubscribes all scanner-owned multi-market streams without disrupting an active main analyzer stream.
   */
  public async unsubscribeScannerTicks(): Promise<void> {
    this.desiredScannerSymbols = [];
    const forgetIds: string[] = [];

    for (const [sym, entry] of Array.from(this.symbolSubRegistry.entries())) {
      if (entry.usedByScanner) {
        entry.usedByScanner = false;
        if (!entry.usedByMain) {
          if (entry.subId) forgetIds.push(entry.subId);
          this.symbolSubRegistry.delete(sym);
        }
      }
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      for (const id of forgetIds) {
        try {
          this.ws.send(JSON.stringify({ forget: id }));
        } catch (e) {
          console.warn('Error forgetting scanner subscription:', e);
        }
      }
    }

    this.emitDiagnostics();
  }

  /**
   * Retrieves official contract proposal pricing from Deriv API if available
   */
  public async getProposal(params: {
    contract_type: string;
    symbol: string;
    amount?: number;
    basis?: 'stake' | 'payout';
    currency?: string;
    duration?: number;
    duration_unit?: 't' | 's' | 'm';
    barrier?: string | number;
    barrier2?: string | number;
  }): Promise<ProposalContractDetails | null> {
    try {
      const payload: Record<string, unknown> = {
        proposal: 1,
        amount: params.amount ?? 1,
        basis: params.basis ?? 'stake',
        contract_type: params.contract_type,
        currency: params.currency ?? 'USD',
        duration: params.duration ?? 1,
        duration_unit: params.duration_unit ?? 't',
        underlying_symbol: params.symbol,
      };
      if (params.barrier !== undefined && params.barrier !== null) {
        payload.barrier = String(params.barrier);
      }
      if (params.barrier2 !== undefined && params.barrier2 !== null) {
        payload.barrier2 = String(params.barrier2);
      }
      const res = await this.sendRequest<ProposalResponse>(payload, 6000);
      return res.proposal || null;
    } catch {
      return null;
    }
  }

  /**
   * Retrieves official contract proposal with comprehensive validation and error details
   */
  public async getContractProposalValidated(
    params: {
      contract_type: string;
      symbol: string;
      amount?: number;
      basis?: 'stake' | 'payout';
      currency?: string;
      duration?: number;
      duration_unit?: 't' | 's' | 'm';
      barrier?: string | number;
      barrier2?: string | number;
    },
    signal?: AbortSignal
  ): Promise<{ success: boolean; proposal?: ProposalContractDetails; error?: string }> {
    try {
      const payload: Record<string, unknown> = {
        proposal: 1,
        amount: params.amount ?? 1,
        basis: params.basis ?? 'stake',
        contract_type: params.contract_type,
        currency: params.currency ?? 'USD',
        duration: params.duration ?? 1,
        duration_unit: params.duration_unit ?? 't',
        underlying_symbol: params.symbol,
      };
      if (params.barrier !== undefined && params.barrier !== null) {
        payload.barrier = String(params.barrier);
      }
      if (params.barrier2 !== undefined && params.barrier2 !== null) {
        payload.barrier2 = String(params.barrier2);
      }
      const res = await this.sendRequest<ProposalResponse>(payload, 7000, signal);
      if (res.proposal) {
        return { success: true, proposal: res.proposal };
      }
      return { success: false, error: 'Deriv API did not return a valid proposal object.' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private proposalCache: Map<
    string,
    { timestamp: number; proposal: ProposalContractDetails }
  > = new Map();

  /**
   * Fetches genuine Deriv proposals for a batch of Over/Under barrier candidates,
   * using a short 20s cache to avoid flooding the WebSocket on every tick.
   */
  public async getOverUnderProposalQuotes(
    params: {
      symbol: string;
      candidates: Array<{ contractType: 'DIGITOVER' | 'DIGITUNDER'; barrier: number }>;
      amount?: number;
      duration?: number;
      duration_unit?: 't' | 's' | 'm';
      currency?: string;
    },
    signal?: AbortSignal
  ): Promise<Record<string, ProposalContractDetails>> {
    const amount = params.amount ?? 1;
    const duration = params.duration ?? 1;
    const durationUnit = params.duration_unit ?? 't';
    const currency = params.currency ?? 'USD';
    const now = Date.now();
    const ttlMs = 20000;

    const results: Record<string, ProposalContractDetails> = {};
    const toFetch: Array<{ key: string; contractType: 'DIGITOVER' | 'DIGITUNDER'; barrier: number }> = [];

    for (const c of params.candidates) {
      if (signal?.aborted) throw new DOMException('Scan cancelled by user', 'AbortError');
      const key = `${c.contractType}_${c.barrier}`;
      const cacheKey = `${params.symbol}|${key}|${amount}|${duration}|${durationUnit}|${currency}`;
      const cached = this.proposalCache.get(cacheKey);
      if (cached && now - cached.timestamp < ttlMs) {
        results[key] = cached.proposal;
      } else {
        toFetch.push({ key, contractType: c.contractType, barrier: c.barrier });
      }
    }

    if (toFetch.length === 0 || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return results;
    }

    // Fetch in parallel batches of 4 to stay responsive and well under Deriv rate limits
    const batchSize = 4;
    for (let i = 0; i < toFetch.length; i += batchSize) {
      if (signal?.aborted) throw new DOMException('Scan cancelled by user', 'AbortError');
      const batch = toFetch.slice(i, i + batchSize);
      const settled = await Promise.allSettled(
        batch.map(async (item) => {
          const propRes = await this.getContractProposalValidated(
            {
              symbol: params.symbol,
              contract_type: item.contractType,
              amount,
              duration,
              duration_unit: durationUnit,
              currency,
              barrier: item.barrier,
            },
            signal
          );
          if (propRes.success && propRes.proposal) {
            const cacheKey = `${params.symbol}|${item.key}|${amount}|${duration}|${durationUnit}|${currency}`;
            this.proposalCache.set(cacheKey, {
              timestamp: Date.now(),
              proposal: propRes.proposal,
            });
            results[item.key] = propRes.proposal;
          }
        })
      );
      void settled;
      if (signal?.aborted) throw new DOMException('Scan cancelled by user', 'AbortError');
    }

    return results;
  }

  /**
   * Fetches genuine Deriv proposals for Matches (DIGITMATCH) and Differs (DIGITDIFF) candidates,
   * using a 20s cache to verify exact payouts and barriers (0-9).
   */
  public async getMatchesDiffersProposalQuotes(
    params: {
      symbol: string;
      candidates: Array<{ contractType: 'DIGITMATCH' | 'DIGITDIFF'; barrier: number }>;
      amount?: number;
      duration?: number;
      duration_unit?: 't' | 's' | 'm';
      currency?: string;
    },
    signal?: AbortSignal
  ): Promise<Record<string, ProposalContractDetails>> {
    const amount = params.amount ?? 1;
    const duration = params.duration ?? 1;
    const durationUnit = params.duration_unit ?? 't';
    const currency = params.currency ?? 'USD';
    const now = Date.now();
    const ttlMs = 20000;

    const results: Record<string, ProposalContractDetails> = {};
    const toFetch: Array<{ key: string; contractType: 'DIGITMATCH' | 'DIGITDIFF'; barrier: number }> = [];

    for (const c of params.candidates) {
      if (signal?.aborted) throw new DOMException('Scan cancelled by user', 'AbortError');
      const key = `${c.contractType}_${c.barrier}`;
      const cacheKey = `${params.symbol}|${key}|${amount}|${duration}|${durationUnit}|${currency}`;
      const cached = this.proposalCache.get(cacheKey);
      if (cached && now - cached.timestamp < ttlMs) {
        results[key] = cached.proposal;
      } else {
        toFetch.push({ key, contractType: c.contractType, barrier: c.barrier });
      }
    }

    if (toFetch.length === 0 || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return results;
    }

    const batchSize = 5;
    for (let i = 0; i < toFetch.length; i += batchSize) {
      if (signal?.aborted) throw new DOMException('Scan cancelled by user', 'AbortError');
      const batch = toFetch.slice(i, i + batchSize);
      await Promise.allSettled(
        batch.map(async (item) => {
          const propRes = await this.getContractProposalValidated(
            {
              symbol: params.symbol,
              contract_type: item.contractType,
              amount,
              duration,
              duration_unit: durationUnit,
              currency,
              barrier: item.barrier,
            },
            signal
          );
          if (propRes.success && propRes.proposal) {
            const cacheKey = `${params.symbol}|${item.key}|${amount}|${duration}|${durationUnit}|${currency}`;
            this.proposalCache.set(cacheKey, {
              timestamp: Date.now(),
              proposal: propRes.proposal,
            });
            results[item.key] = propRes.proposal;
          }
        })
      );
      if (signal?.aborted) throw new DOMException('Scan cancelled by user', 'AbortError');
    }

    return results;
  }

  /**
   * Generic cached batched proposal fetcher across all supported contract types,
   * barriers, and durations under identical stake/currency conditions.
   * Supports bypassCache for fresh live re-scanning and AbortSignal cancellation.
   */
  public async getProposalBatch(
    params: {
      symbol: string;
      requests: Array<{
        key: string;
        contractType: string;
        barrier?: string | number | null;
        barrier2?: string | number | null;
        duration?: number;
        durationUnit?: 't' | 's' | 'm';
      }>;
      amount?: number;
      currency?: string;
    },
    options?: { bypassCache?: boolean; signal?: AbortSignal }
  ): Promise<Record<string, ProposalContractDetails>> {
    const amount = params.amount ?? 1;
    const currency = params.currency ?? 'USD';
    const now = Date.now();
    const ttlMs = 20000;
    const signal = options?.signal;
    const bypassCache = Boolean(options?.bypassCache);

    const results: Record<string, ProposalContractDetails> = {};
    const toFetch: typeof params.requests = [];

    for (const item of params.requests) {
      if (signal?.aborted) {
        throw new DOMException('Scan cancelled by user', 'AbortError');
      }
      const dur = item.duration ?? 1;
      const unit = item.durationUnit ?? 't';
      const bStr = item.barrier !== undefined && item.barrier !== null ? String(item.barrier) : '';
      const b2Str = item.barrier2 !== undefined && item.barrier2 !== null ? String(item.barrier2) : '';
      const cacheKey = `${params.symbol}|${item.contractType}|${bStr}|${b2Str}|${amount}|${dur}|${unit}|${currency}`;
      const cached = !bypassCache ? this.proposalCache.get(cacheKey) : undefined;
      if (cached && now - cached.timestamp < ttlMs) {
        results[item.key] = cached.proposal;
      } else {
        toFetch.push(item);
      }
    }

    if (toFetch.length === 0 || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return results;
    }

    const batchSize = 4;
    for (let i = 0; i < toFetch.length; i += batchSize) {
      if (signal?.aborted) {
        throw new DOMException('Scan cancelled by user', 'AbortError');
      }
      const batch = toFetch.slice(i, i + batchSize);
      await Promise.allSettled(
        batch.map(async (item) => {
          const dur = item.duration ?? 1;
          const unit = item.durationUnit ?? 't';
          const propRes = await this.getContractProposalValidated(
            {
              symbol: params.symbol,
              contract_type: item.contractType,
              amount,
              duration: dur,
              duration_unit: unit,
              currency,
              barrier: item.barrier ?? undefined,
              barrier2: item.barrier2 ?? undefined,
            },
            signal
          );
          if (propRes.success && propRes.proposal) {
            const bStr = item.barrier !== undefined && item.barrier !== null ? String(item.barrier) : '';
            const b2Str = item.barrier2 !== undefined && item.barrier2 !== null ? String(item.barrier2) : '';
            const cacheKey = `${params.symbol}|${item.contractType}|${bStr}|${b2Str}|${amount}|${dur}|${unit}|${currency}`;
            this.proposalCache.set(cacheKey, {
              timestamp: Date.now(),
              proposal: propRes.proposal,
            });
            results[item.key] = propRes.proposal;
          }
        })
      );
      if (signal?.aborted) {
        throw new DOMException('Scan cancelled by user', 'AbortError');
      }
      if (i + batchSize < toFetch.length) {
        await new Promise<void>((res) => setTimeout(res, 75));
      }
    }

    return results;
  }

  /**
   * Unsubscribes the main analyzer's live tick stream cleanly (preserves scanner stream if active on same symbol)
   */
  public async unsubscribeTicks(): Promise<void> {
    const prevSym = this.activeTickSymbol;
    const subId = this.activeSubscriptionId;
    this.activeSubscriptionId = null;
    this.activeTickSymbol = null;
    this.lastMainTickEpoch = 0;
    this.duplicateTicksBlocked = 0;
    this.sequenceGapsDetected = 0;
    this.subscriptionStatus = 'IDLE';
    this.subscriptionError = null;
    this.emitSubscriptionStatus();

    let shouldForget = Boolean(subId);
    if (prevSym) {
      const entry = this.symbolSubRegistry.get(prevSym);
      if (entry) {
        entry.usedByMain = false;
        if (entry.usedByScanner) {
          shouldForget = false;
        } else {
          this.symbolSubRegistry.delete(prevSym);
        }
      }
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN && shouldForget && subId) {
      try {
        this.ws.send(JSON.stringify({ forget: subId }));
      } catch (e) {
        console.warn('Error sending forget:', e);
      }
    }

    this.emitDiagnostics();
  }
}

// Global reusable singleton instance
export const derivService = new DerivWebSocketService();
