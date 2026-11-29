/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DerivContract, DerivSymbol, ProposalContractDetails } from '../types/deriv';
import {
  PredictionResult,
  RiskGuardianState,
  StrategyPairConfig,
  StrategyPairKey,
  StrategyParameters,
} from '../types/strategy';
import { analyzeDigitStrategy } from './digitAnalysis';
import { analyzePriceStrategy } from './priceAnalysis';

export const STRATEGY_PAIRS: StrategyPairConfig[] = [
  {
    key: 'EVEN_ODD',
    label: 'EVEN / ODD',
    category: 'digits',
    contractTypes: ['DIGITEVEN', 'DIGITODD'],
    sideAName: 'EVEN',
    sideBName: 'ODD',
    description: 'Predict whether the last decimal digit of the next tick quote will be Even (0, 2, 4, 6, 8) or Odd (1, 3, 5, 7, 9).',
  },
  {
    key: 'MATCHES_DIFFERS',
    label: 'MATCHES / DIFFERS',
    category: 'digits',
    contractTypes: ['DIGITMATCH', 'DIGITDIFF'],
    sideAName: 'MATCHES',
    sideBName: 'DIFFERS',
    description: 'Predict whether the last decimal digit will match your chosen target digit or differ from it.',
    requiresTargetDigit: true,
  },
  {
    key: 'OVER_UNDER',
    label: 'OVER / UNDER',
    category: 'digits',
    contractTypes: ['DIGITOVER', 'DIGITUNDER'],
    sideAName: 'OVER',
    sideBName: 'UNDER',
    description: 'Predict whether the last decimal digit will be strictly greater than or strictly less than your barrier digit.',
    requiresBarrierDigit: true,
  },
  {
    key: 'RISE_FALL',
    label: 'RISE / FALL',
    category: 'price',
    contractTypes: ['CALL', 'PUT'],
    sideAName: 'RISE (CALL)',
    sideBName: 'FALL (PUT)',
    description: 'Predict whether the exit price will be strictly higher (Rise) or lower (Fall) than the entry tick price.',
  },
  {
    key: 'HIGHER_LOWER',
    label: 'HIGHER / LOWER',
    category: 'price',
    contractTypes: ['HIGHER', 'LOWER'],
    sideAName: 'HIGHER',
    sideBName: 'LOWER',
    description: 'Predict whether the market price will end higher or lower than a price barrier after the duration.',
  },
  {
    key: 'TOUCH_NOTOUCH',
    label: 'TOUCH / NO TOUCH',
    category: 'price',
    contractTypes: ['ONETOUCH', 'NOTOUCH'],
    sideAName: 'TOUCH',
    sideBName: 'NO TOUCH',
    description: 'Predict whether the market price will touch or not touch a specified price barrier at any point during the contract.',
  },
  {
    key: 'ENDS_IN_OUT',
    label: 'ENDS BETWEEN / OUTSIDE',
    category: 'price',
    contractTypes: ['EXPIRYRANGE', 'EXPIRYMISS'],
    sideAName: 'ENDS BETWEEN',
    sideBName: 'ENDS OUTSIDE',
    description: 'Predict whether the exit tick price will end inside (Between) or outside a high/low barrier channel.',
  },
];

/**
 * Checks which paired strategies are supported by the selected market's contracts_for response
 */
export function getSupportedStrategies(availableContracts: DerivContract[]): Set<StrategyPairKey> {
  const supported = new Set<StrategyPairKey>();
  if (!availableContracts || availableContracts.length === 0) {
    return supported;
  }

  const contractTypeSet = new Set(availableContracts.map((c) => c.contract_type.toUpperCase()));

  STRATEGY_PAIRS.forEach((strat) => {
    const hasSideA = contractTypeSet.has(strat.contractTypes[0].toUpperCase());
    const hasSideB = contractTypeSet.has(strat.contractTypes[1].toUpperCase());
    if (hasSideA && hasSideB) {
      supported.add(strat.key);
    }
  });

  return supported;
}

/**
 * Main coordinator function that delegates to either digitAnalysis or priceAnalysis.
 * Never crosses boundaries.
 */
export function runMarketAnalysis(
  strategyKey: StrategyPairKey,
  symbol: string,
  prices: number[],
  pipSize: number,
  params: StrategyParameters,
  marketInfo?: DerivSymbol | null,
  options?: {
    quotedProposals?: Record<string, ProposalContractDetails>;
    riskGuardianState?: RiskGuardianState;
    fullPrices?: number[];
    contractBarrierInfo?: {
      higherLowerBarrier?: string;
      touchBarrier?: string;
      rangeHighBarrier?: string;
      rangeLowBarrier?: string;
    };
  }
): PredictionResult {
  const config = STRATEGY_PAIRS.find((s) => s.key === strategyKey);
  const category = config?.category ?? 'digits';

  if (category === 'digits') {
    return analyzeDigitStrategy(strategyKey, symbol, prices, pipSize, params, marketInfo, options);
  } else {
    return analyzePriceStrategy(strategyKey, symbol, prices, pipSize, params, marketInfo, options);
  }
}
