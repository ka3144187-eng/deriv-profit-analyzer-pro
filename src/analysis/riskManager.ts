/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  RiskGuardianState,
  SettledContract,
  StrategyParameters,
  StrategySuspensionRecord,
} from '../types/strategy';

export function buildStrategyRiskKey(marketSymbol: string, contractType: string): string {
  return `${marketSymbol}|${contractType.toUpperCase()}`;
}

/**
 * Evaluates per-(marketSymbol, contractType) consecutive losses and rolling performance deterioration.
 * Supports reactivation resets via params.reactivatedStrategies (`${marketSymbol}|${contractType}` -> timestamp).
 */
export function evaluateStrategySuspensions(
  contracts: SettledContract[],
  params: StrategyParameters
): StrategySuspensionRecord[] {
  const recommendedStake = Math.max(0.35, Math.min(100, params.stake ?? 1.0));
  const consecutiveLossLimit = params.consecutiveLossLimit ?? 3;
  const reactivatedMap = params.reactivatedStrategies ?? {};

  const settled = contracts
    .filter((c) => c.status !== 'PENDING')
    .sort((a, b) => (a.settledAt ?? a.createdAt) - (b.settledAt ?? b.createdAt));

  const grouped = new Map<string, SettledContract[]>();
  for (const c of settled) {
    const key = buildStrategyRiskKey(c.marketSymbol, c.contractType);
    const resetAt = reactivatedMap[key] ?? 0;
    const tradeTime = c.settledAt ?? c.createdAt;
    if (tradeTime <= resetAt) {
      continue;
    }
    const list = grouped.get(key) ?? [];
    list.push(c);
    grouped.set(key, list);
  }

  const suspensions: StrategySuspensionRecord[] = [];

  grouped.forEach((trades, keyId) => {
    if (trades.length === 0) return;

    let consecutiveLosses = 0;
    for (let i = trades.length - 1; i >= 0; i--) {
      if (trades[i].status === 'LOST') {
        consecutiveLosses++;
      } else {
        break;
      }
    }

    const recentWindow = trades.slice(-10);
    const wins = recentWindow.filter((c) => c.status === 'WON').length;
    const recentWinRatePct =
      recentWindow.length > 0 ? Math.round((wins / recentWindow.length) * 1000) / 10 : 0;
    const avgBreakEvenPct =
      recentWindow.length > 0
        ? Math.round(
            (recentWindow.reduce(
              (sum, c) => sum + (c.payout > 0 ? (c.stake / c.payout) * 100 : 50),
              0
            ) /
              recentWindow.length) *
              10
          ) / 10
        : 50;
    const recentNetPnL =
      Math.round(recentWindow.reduce((sum, c) => sum + c.profit, 0) * 100) / 100;

    // Detect payout-aware consecutive losses (high-payout Matches ~8.9x tolerates slightly higher natural variance,
    // while standard ~1.1x–2.5x contracts suspend tightly at consecutiveLossLimit)
    const avgMultiplier =
      recentWindow.reduce((sum, c) => sum + (c.stake > 0 && c.payout > 0 ? c.payout / c.stake : 1.9), 0) /
      Math.max(1, recentWindow.length);
    const effectiveConsecutiveCap =
      avgMultiplier >= 5.0
        ? Math.max(consecutiveLossLimit + 3, 6)
        : consecutiveLossLimit;

    const hitConsecutiveCap = consecutiveLosses >= effectiveConsecutiveCap;
    const hitRollingDeterioration =
      recentWindow.length >= 6 &&
      recentWinRatePct < avgBreakEvenPct - 12 &&
      recentNetPnL < -recommendedStake * 2.5;

    if (hitConsecutiveCap || hitRollingDeterioration) {
      const sampleContract = trades[trades.length - 1];
      const reasons: string[] = [];
      if (hitConsecutiveCap) {
        reasons.push(
          `${consecutiveLosses} consecutive losses (cap ${effectiveConsecutiveCap})`
        );
      }
      if (hitRollingDeterioration) {
        reasons.push(
          `rolling win rate ${recentWinRatePct.toFixed(1)}% < break-even ${avgBreakEvenPct.toFixed(1)}% (PnL ${recentNetPnL >= 0 ? '+' : ''}$${recentNetPnL.toFixed(2)})`
        );
      }
      suspensions.push({
        strategyKeyId: keyId,
        marketSymbol: sampleContract.marketSymbol,
        contractType: sampleContract.contractType.toUpperCase(),
        consecutiveLosses,
        recentTradesCount: recentWindow.length,
        recentWinRatePct,
        breakEvenWinRatePct: avgBreakEvenPct,
        recentNetPnL,
        reason: `Strategy ${sampleContract.marketSymbol} ${sampleContract.contractType} suspended: ${reasons.join('; ')}. Requires fresh statistical validation reset.`,
        lastTradeAt: sampleContract.settledAt ?? sampleContract.createdAt,
        canReactivate: true,
      });
    }
  });

  return suspensions;
}

export function isStrategySuspended(
  riskState: RiskGuardianState | undefined,
  marketSymbol: string,
  contractType: string
): StrategySuspensionRecord | undefined {
  if (!riskState?.suspendedStrategies || riskState.suspendedStrategies.length === 0) {
    return undefined;
  }
  const key = buildStrategyRiskKey(marketSymbol, contractType);
  return riskState.suspendedStrategies.find((s) => s.strategyKeyId === key);
}

/**
 * Evaluates smart non-Martingale risk management constraints:
 * - Fixed stake only (strictly forbids stake doubling after losses)
 * - Consecutive loss limit per market or session
 * - Daily net loss limit
 * - Maximum active pending exposure limit
 * - Per-(market, contractType) strategy suspension & rolling deterioration guard
 */
export function evaluateRiskGuardian(
  contracts: SettledContract[],
  params: StrategyParameters,
  marketSymbol?: string,
  tickEpochs?: number[]
): RiskGuardianState {
  const recommendedStake = Math.max(0.35, Math.min(100, params.stake ?? 1.0));
  const consecutiveLossLimit = params.consecutiveLossLimit ?? 3;
  const cooldownTicks = Math.max(0, params.cooldownTicks ?? 10);
  const maxDailyLoss = params.maxDailyLoss ?? 15.0;
  const maxExposure = params.maxExposure ?? 5.0;
  const maxSessionTrades = params.maxSessionTrades ?? 50;

  const now = new Date();
  const startOfDayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const settled = contracts
    .filter((c) => c.status !== 'PENDING')
    .sort((a, b) => (a.settledAt ?? a.createdAt) - (b.settledAt ?? b.createdAt));

  const pending = contracts.filter((c) => c.status === 'PENDING');
  const activeExposure = Math.round(pending.reduce((sum, c) => sum + c.stake, 0) * 100) / 100;

  // Daily P&L
  const todaySettled = settled.filter((c) => (c.settledAt ?? c.createdAt) >= startOfDayMs);
  const dailyNetPnL = Math.round(todaySettled.reduce((sum, c) => sum + c.profit, 0) * 100) / 100;

  // Current consecutive losses (prefer market-specific if marketSymbol provided, also check global)
  const relevantSettled = marketSymbol
    ? settled.filter((c) => c.marketSymbol === marketSymbol)
    : settled;

  let consecutiveLosses = 0;
  for (let i = relevantSettled.length - 1; i >= 0; i--) {
    if (relevantSettled[i].status === 'LOST') {
      consecutiveLosses++;
    } else {
      break;
    }
  }

  // Rolling model deterioration check (last 12 settled trades in this market)
  const recentWindow = relevantSettled.slice(-12);
  let isModelDeteriorating = false;
  if (recentWindow.length >= 10) {
    const recentPnL = recentWindow.reduce((sum, c) => sum + c.profit, 0);
    const avgBreakEven =
      recentWindow.reduce((sum, c) => sum + (c.payout > 0 ? c.stake / c.payout : 0.5), 0) /
      recentWindow.length;
    const recentWinRate =
      recentWindow.filter((c) => c.status === 'WON').length / recentWindow.length;
    if (recentPnL < -recommendedStake * 3.5 && recentWinRate < avgBreakEven - 0.12) {
      isModelDeteriorating = true;
    }
  }

  // Tick-based Cooldown Calculation since the most recent settled loss
  let cooldownTicksRemaining = 0;
  const lastTrade = relevantSettled[relevantSettled.length - 1];
  if (lastTrade && (consecutiveLosses >= consecutiveLossLimit || isModelDeteriorating)) {
    const lastLossEpochSec =
      lastTrade.exitEpoch ??
      Math.floor((lastTrade.settledAt ?? lastTrade.createdAt) / 1000);
    const ticksElapsedAfterLoss =
      tickEpochs && tickEpochs.length > 0
        ? tickEpochs.filter((ep) => ep > lastLossEpochSec).length
        : 0;
    const requiredCooldown = isModelDeteriorating
      ? Math.max(cooldownTicks, 15)
      : cooldownTicks;
    if (requiredCooldown > 0) {
      cooldownTicksRemaining = Math.max(0, requiredCooldown - ticksElapsedAfterLoss);
    } else {
      // If cooldownTicks == 0, keep suspended until a win or manual reactivation
      cooldownTicksRemaining = 1;
    }
  }

  const suspensionReasons: string[] = [];

  if (consecutiveLosses >= consecutiveLossLimit && cooldownTicksRemaining > 0) {
    suspensionReasons.push(
      `Protective Cooldown Active on ${marketSymbol ?? 'session'} (${consecutiveLosses}/${consecutiveLossLimit} consecutive losses — ${cooldownTicksRemaining} ticks remaining before re-entry).`
    );
  }
  if (dailyNetPnL <= -Math.abs(maxDailyLoss)) {
    suspensionReasons.push(
      `Daily loss limit reached ($${Math.abs(dailyNetPnL).toFixed(2)} lost vs $${maxDailyLoss.toFixed(2)} max daily limit).`
    );
  }
  if (activeExposure + recommendedStake > maxExposure) {
    suspensionReasons.push(
      `Maximum pending exposure reached ($${activeExposure.toFixed(2)} active vs $${maxExposure.toFixed(2)} max exposure).`
    );
  }
  if (todaySettled.length >= maxSessionTrades) {
    suspensionReasons.push(
      `Daily session trade cap reached (${todaySettled.length}/${maxSessionTrades} trades).`
    );
  }
  if (isModelDeteriorating && cooldownTicksRemaining > 0) {
    suspensionReasons.push(
      `Model deterioration guard triggered on ${marketSymbol ?? 'active market'}: recent rolling win rate fell significantly below break-even (${cooldownTicksRemaining} cooldown ticks remaining).`
    );
  }

  const suspendedStrategies = evaluateStrategySuspensions(contracts, params);

  return {
    isSuspended: suspensionReasons.length > 0,
    suspensionReasons,
    consecutiveLosses,
    consecutiveLossLimit,
    cooldownTicksRemaining,
    dailyNetPnL,
    maxDailyLoss,
    activeExposure,
    maxExposure,
    sessionTradeCount: todaySettled.length,
    maxSessionTrades,
    recommendedStake,
    antiMartingaleNotice: `FIXED STAKE ENFORCED ($${recommendedStake.toFixed(2)}): Martingale and stake doubling after losses are permanently disabled.`,
    suspendedStrategies,
  };
}
