/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { ConnectionStatus, DerivAPIError } from '../types/deriv';

interface ConnectionBannerProps {
  connectionStatus: ConnectionStatus;
  apiError: DerivAPIError | null;
  onRetry: () => void;
  onDismissError: () => void;
}

export const ConnectionBanner: React.FC<ConnectionBannerProps> = ({
  connectionStatus,
  apiError,
  onRetry,
  onDismissError,
}) => {
  if (connectionStatus === 'CONNECTED' && !apiError) {
    return null;
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
      {connectionStatus !== 'CONNECTED' && (
        <div
          role="alert"
          className={`mb-3 p-3.5 rounded-lg border flex items-center justify-between gap-3 text-sm ${
            connectionStatus === 'RECONNECTING'
              ? 'bg-amber-950/40 border-amber-800/70 text-amber-200'
              : 'bg-rose-950/40 border-rose-800/70 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {connectionStatus === 'RECONNECTING' ? (
              <RefreshCw className="w-4 h-4 shrink-0 text-amber-400 animate-spin" />
            ) : (
              <WifiOff className="w-4 h-4 shrink-0 text-rose-400" />
            )}
            <div>
              <p className="font-semibold text-xs tracking-wide uppercase">
                {connectionStatus === 'RECONNECTING'
                  ? 'Re-establishing Deriv WebSocket Connection...'
                  : 'Deriv Market Data Feed Disconnected'}
              </p>
              <p className="text-xs opacity-90 mt-0.5">
                {connectionStatus === 'RECONNECTING'
                  ? 'Attempting automatic reconnect with controlled backoff to official Deriv servers...'
                  : 'Cannot stream live ticks or query markets. Please check your internet connection.'}
              </p>
            </div>
          </div>
          <button
            onClick={onRetry}
            className="px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-white transition-colors shrink-0"
          >
            Reconnect Now
          </button>
        </div>
      )}

      {apiError && (
        <div
          role="alert"
          className="mb-3 p-3.5 rounded-lg border bg-rose-950/30 border-rose-800/60 text-rose-200 flex items-start justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-mono font-bold text-rose-300 uppercase tracking-wide">
                Deriv API Notice [{apiError.code}]:
              </span>{' '}
              <span>{apiError.message}</span>
            </div>
          </div>
          <button
            onClick={onDismissError}
            className="text-rose-400 hover:text-rose-200 font-bold px-1 text-sm leading-none"
            title="Dismiss error notice"
          >
            &times;
          </button>
        </div>
      )}
    </div>
  );
};
