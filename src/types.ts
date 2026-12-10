export type InstrumentId =
  | 'NASDAQ'
  | 'SPX500'
  | 'DOW_JONES'
  | 'GOLD'
  | 'NQ_F'
  | 'ES_F'
  | 'YM_F'
  | 'GC_F'
  | 'EURUSD'
  | 'GBPUSD'
  | 'USDJPY';

export type CalculatorInstrumentId = InstrumentId;

export type TimeFrame = '5m' | '15m' | '1h' | '4h' | '1D';

export type SignalType = 'STRONG_BUY' | 'BUY' | 'NEUTRAL' | 'SELL' | 'STRONG_SELL';

export type ExecutionType =
  | 'BUY MARKET'
  | 'SELL MARKET'
  | 'BUY LIMIT'
  | 'SELL LIMIT'
  | 'BUY STOP'
  | 'SELL STOP'
  | 'Market Execution'
  | 'Buy Limit'
  | 'Sell Limit'
  | 'Buy Stop'
  | 'Sell Stop';

export interface OrderValidationResult {
  isValid: boolean;
  orderType: 'BUY MARKET' | 'SELL MARKET' | 'BUY LIMIT' | 'SELL LIMIT' | 'BUY STOP' | 'SELL STOP';
  errorRo?: string;
  errorEn?: string;
  ruleExplanationRo: string;
  ruleExplanationEn: string;
}

export interface MarketQuote {
  id: InstrumentId;
  symbol: string;
  name: string;
  tradingViewSymbol: string;
  price: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  open: number;
  previousClose: number;
  /** What the daily change is measured against: MT5 broker close, a real provider close, the first print of the session, or nothing (variation hidden). */
  previousCloseSource?: 'MT5' | 'Close' | 'SessionOpen' | 'None';
  volume: string;
  source: 'LSE' | 'WebSocket Live Stream' | 'Twelve Data' | 'Yahoo Finance' | 'Live Market Feed' | 'MT5 Bridge' | 'Yahoo Finance (Close)' | 'Fallback';
  timestamp: string;
  rsi: number;
  macd: {
    value: number;
    signal: number;
    histogram: number;
  };
  ema20: number;
  sma50: number;
  sma200: number;
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  atr?: number;
}

export interface TradingSignal {
  id: string;
  userId?: string;
  signal_id?: string; // Legacy / MT5 bridge alias of id
  instrumentId: InstrumentId;
  instrumentName: string;
  symbol: string;
  type: SignalType;
  executionType?: ExecutionType;
  currentMarketPrice?: number;
  timeframe: TimeFrame;
  entryPrice: number;
  entryRangeMin: number;
  entryRangeMax: number;
  stopLoss: number;
  targetPrice1: number;
  targetPrice2: number;
  // Legacy only: new signals have just TP1 and TP2. Old records still carry a TP3 value.
  targetPrice3?: number;
  riskRewardRatio: string;
  confidencePercent: number;
  status: 'ACTIVE' | 'RUNNING' | 'TARGET_HIT' | 'EXPIRED' | 'CANCELLED' | 'CLOSED';
  outcomeStatus?:
    | 'PENDING'
    | 'RUNNING'
    | 'TP1_HIT'
    | 'TP2_HIT'
    | 'TP3_HIT'
    | 'SL_HIT'
    | 'CANCELLED'
    | 'ACTIVE'
    | 'MANUAL_PROFIT'
    | 'MANUAL_LOSS'
    | 'MANUAL_BE'
    | 'MANUAL_CLOSED';
  firstHitMilestone?: 'TP1' | 'TP2' | 'TP3' | 'SL' | 'ENTRY' | 'PENDING' | 'CANCELLED' | 'MANUAL_CLOSE';
  // True while the 80% TP1 mode has closed part of the position and the rest still runs to TP2.
  tp1RunnerActive?: boolean;
  // True when the 20% runner was stopped at Break-Even after the 80% TP1 split.
  tp1RunnerClosedAtBe?: boolean;
  // Single derived result of the 80% TP1 split. Read it through getTp1RunnerResult().
  tp1RunnerResult?: 'open' | 'be' | 'tp2' | 'sl' | 'tp1';
  // True when the signal was generated in the 80% TP1 mode (SL to Break-Even, runner to TP2).
  // Full close signals end at TP1, so their TP2 is not a real target.
  tp1PartialBe?: boolean;
  isBeHitAfterTp1?: boolean;
  isBeHitAfterTp2?: boolean;
  isEntryTriggered?: boolean;
  mt5Placed?: boolean;
  /** Real level (swing high/low or order block) behind the pending entry. */
  structureLevel?: number;
  structureKind?: 'SWING_LOW' | 'SWING_HIGH' | 'BULLISH_OB' | 'BEARISH_OB' | 'MARKET' | 'NONE';
  structureSource?: string;
  /** Higher timeframe trend used by the counter-trend filter. */
  htfTrend?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  htfTimeframe?: string;
  htfSource?: string;
  mt5PlacedAt?: string;
  ninjaTraderPlaced?: boolean;
  ninjaTraderPlacedAt?: string;
  targetAccounts?: string[]; // e.g. ['all'] or ['acc_1', 'acc_2']
  placedAccounts?: Record<
    string,
    {
      placed: boolean;
      placedAt?: string;
      orderTicket?: string | number;
      dealTicket?: string | number;
      platform?: 'MT5' | 'NINJATRADER';
      pnl?: number;
      status?: string;
      accountNumber?: string | number;
    }
  >;
  pnl?: number;
  realizedProfit?: number;
  liveProfit?: number;
  exitPrice?: number;
  // Maximum Favorable / Adverse Excursion tracking (price levels and R multiples reached while running)
  mfePrice?: number;
  maePrice?: number;
  mfeR?: number;
  maeR?: number;
  closedAt?: string;
  isManualClose?: boolean;
  closedManually?: boolean;
  accountSource?: 'MT5' | 'NINJATRADER' | 'SIM' | 'AUTO';
  cancelReason?: string;
  cancelReasonRo?: string;
  cancelReasonEn?: string;
  title: string;
  titleRo?: string;
  titleEn?: string;
  summary: string;
  summaryRo?: string;
  summaryEn?: string;
  rationale: string;
  rationaleRo?: string;
  rationaleEn?: string;
  keyLevels: {
    resistance: number[];
    support: number[];
    poc?: number;
    val?: number;
    vah?: number;
    /**
     * STRUCTURE = real swing levels or order blocks, so the lists can be called
     * support and resistance. DERIVED = numbers around the entry, shown with
     * neutral labels only.
     */
    source?: 'STRUCTURE' | 'DERIVED';
  };
  orderFlow?: {
    delta: number;
    deltaStatus: 'BULLISH_ABSORPTION' | 'BEARISH_ABSORPTION' | 'STRONG_BUY_IMBALANCE' | 'STRONG_SELL_IMBALANCE' | 'NEUTRAL_ACCUMULATION';
    buyVolumePercent: number;
    sellVolumePercent: number;
    imbalanceType: 'BUY_SIDE_STACKED' | 'SELL_SIDE_STACKED' | 'BALANCED_LIQUIDITY';
    institutionalPressure: 'HIGH_BUYING' | 'HIGH_SELLING' | 'BALANCED';
    absorptionLevel?: number;
  };
  indicators: {
    rsiStatus: string;
    macdStatus: string;
    movingAverages: string;
    volatility: string;
  };
  macroFactors: string[];
  atr?: number;
  atrDaily?: number;
  atrMultiplierSL?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface AIAnalysisResponse {
  timestamp: string;
  marketOverview: string;
  overallSentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  signals: TradingSignal[];
  macroEvents: {
    title: string;
    impact: 'HIGH' | 'MEDIUM' | 'LOW';
    description: string;
  }[];
}

export interface UserApiKeys {
  geminiApiKey?: string;
  lseKey?: string;
  twelveDataKey?: string;
}

export interface BridgeAccount {
  id: string; // 'acc_1' | 'acc_2' | 'acc_3'
  slot: number; // 1 | 2 | 3
  name: string; // e.g. "Cont 1 (Principal)", "Cont 2 (VT Markets)", "Cont 3 (NinjaTrader)"
  platform: 'MT5' | 'NINJATRADER';
  apiKey: string;
  accountNumber?: string | number;
  accountServer?: string;
  accountCompany?: string;
  accountCurrency?: string;
  balance?: number;
  equity?: number;
  lastConnectedAt?: string;
  status?: 'active' | 'inactive';
}

export type SubscriptionTier = 'basic' | 'gold' | 'diamond';

export interface UserProfile {
  id: string;
  username: string;
  createdAt: string;
  token?: string;
  inviteCodeUsed?: string;
  role?: 'admin' | 'user';
  status?: 'active' | 'blocked';
  subscriptionTier?: SubscriptionTier;
  subscriptionExpiresAt?: string;
  subscriptionDaysLeft?: number;
  accountBalance?: number;
  equity?: number;
  leverage?: number;
  mt5AccountNumber?: string | number;
  mt5AccountServer?: string;
  mt5AccountCurrency?: string;
  mt5AccountCompany?: string;
  mt5LastConnectedAt?: string;
  mt5ApiKey?: string;
  ninjaTraderAccountNumber?: string | number;
  ninjaTraderAccountName?: string;
  ninjaTraderAccountCurrency?: string;
  ninjaTraderLastConnectedAt?: string;
  ninjaTraderApiKey?: string;
  apiKeys?: {
    mt5ApiKey?: string;
    ninjaTraderApiKey?: string;
    geminiApiKey?: string;
    lseKey?: string;
    twelveDataKey?: string;
  };
  riskSettings?: {
    riskPerTrade?: number;
    maxDailyLoss?: number;
    dailyProfitTarget?: number;
    maxTradesPerDay?: number;
    maxTradesPerSymbol?: number;
    minSignalScore?: number;
    minRiskReward?: number;
    tp1ScaleOut?: number;
    autoBreakEven?: boolean;
    tp1PartialBe?: boolean;
    stopTradingOnLoss?: boolean;
    trailingStop?: boolean;
    trailingStopPoints?: number;
    trailingStopBaseAsset?: InstrumentId;
    trailingStopPointsPerAsset?: Partial<Record<InstrumentId, number>>;
    trailingStopCustomOverrides?: Partial<Record<InstrumentId, number>>;
    leverage?: number;
    isCustomized?: boolean;
  };
  signals?: TradingSignal[];
  tradeJournal?: TradeJournalEntry[];
  deletedSignalIds?: string[];
  deletedJournalTradeIds?: string[];
  mt5OpenPositions?: any[];
  mt5OpenOrders?: any[];
  bridgeAccounts?: BridgeAccount[];
  tradeScheduler?: TradeSchedulerConfig;
}

export interface ScheduledTradeRow {
  instrumentId: InstrumentId;
  enabled: boolean;
  timeSlot1: string; // e.g. "09:30" or ""
  timeSlot2: string; // e.g. "15:30" or ""
  timeSlot3: string; // e.g. "17:00" or ""
  targetAccounts?: string[]; // e.g. ['all'] or ['acc_1', 'acc_2']
  timeframe?: TimeFrame; // default '1h'
  strategy?: string; // default 'Auto Smart Structure'
}

export interface ScheduledExecutionLog {
  id: string;
  timestamp: string; // ISO string
  timeSlot: string; // e.g. "15:30"
  instrumentId: InstrumentId;
  signalId?: string;
  signalTitle?: string;
  signalType?: string;
  executionType?: string;
  targetAccounts?: string[];
  status: 'SUCCESS' | 'MARKET_CLOSED' | 'ERROR' | 'FILTERED';
  message?: string;
}

export interface TradeSchedulerConfig {
  enabled: boolean;
  timezone: string; // 'Europe/Bucharest'
  slot1Enabled?: boolean; // Slot 1 ON/OFF toggle
  slot2Enabled?: boolean; // Slot 2 ON/OFF toggle
  slot3Enabled?: boolean; // Slot 3 ON/OFF toggle
  items: ScheduledTradeRow[];
  logs?: ScheduledExecutionLog[];
}

export interface TradeJournalEntry {
  id: string;
  date: string; // "YYYY-MM-DD"
  time?: string; // "15:30"
  instrumentId: InstrumentId | string;
  symbol: string;
  instrumentName?: string;
  direction: 'BUY' | 'SELL';
  executionType?: string;
  entryPrice: number;
  exitPrice?: number;
  stopLoss: number;
  takeProfit?: number;
  rrAchieved: number; // e.g. 2.5, -1.0, 0
  pnl?: number; // Realized P&L in USD / currency
  lotSize?: number;
  status: 'WIN' | 'LOSS' | 'BREAKEVEN' | 'RUNNING';
  outcomeLabel?: string; // "TP1 Hit", "TP2 Hit", "SL Hit", "Manual Exit", "BE Hit"
  setup?: string; // "Fair Value Gap (FVG)", "Order Block", "Trend Following", "Scalp"
  notes?: string;
  timeframe?: string;
  linkedSignalId?: string;
  isManual?: boolean;
  isManualClose?: boolean;
  closedManually?: boolean;
  generatedAt?: string; // Exact ISO timestamp when trade was generated / opened
  entryDate?: string; // Date of generation / entry "YYYY-MM-DD"
  entryTime?: string; // Hour of generation / entry "HH:mm"
  exitDate?: string; // Date when trade was closed
  exitTime?: string; // Hour when trade was closed / profit marked
  closedAt?: string; // ISO timestamp when trade closed / profit marked
  createdAt: string;
  updatedAt?: string;
}

export interface InviteCodeItem {
  code: string;
  createdByName?: string;
  createdAt: string;
  usesCount: number;
  maxUses?: number;
  validityDays?: number;
  expiresAt?: string;
  isActive?: boolean;
  note?: string;
  tier?: SubscriptionTier; // pachetul primit de utilizatorii care se inregistreaza cu acest cod
}

export interface AuthState {
  user: UserProfile | null;
  token: string | null;
  isAuthenticated: boolean;
}

export interface DailyMacroBriefing {
  date: string; // "YYYY-MM-DD"
  timestamp: string; // ISO
  titleRo: string;
  titleEn: string;
  source: string;
  marketSentiment: 'RISK_ON' | 'RISK_OFF' | 'NEUTRAL';
  yesterdayRecap: {
    summaryRo: string;
    summaryEn: string;
    keyEventsYesterday: {
      titleRo: string;
      titleEn: string;
      currency: string;
      impact: 'HIGH' | 'MEDIUM' | 'LOW';
      actual?: string;
      forecast?: string;
      previous?: string;
      effectRo: string;
      effectEn: string;
    }[];
    marketReactionRo: string;
    marketReactionEn: string;
  };
  indicesOutlook: {
    bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    summaryRo: string;
    summaryEn: string;
    nasdaq: {
      currentPrice?: number;
      expectedMoveRo: string;
      expectedMoveEn: string;
      supportLevel: string;
      resistanceLevel: string;
      keyFocusRo: string;
      keyFocusEn: string;
    };
    spx500: {
      currentPrice?: number;
      expectedMoveRo: string;
      expectedMoveEn: string;
      supportLevel: string;
      resistanceLevel: string;
      keyFocusRo: string;
      keyFocusEn: string;
    };
    dowJones: {
      currentPrice?: number;
      expectedMoveRo: string;
      expectedMoveEn: string;
      supportLevel: string;
      resistanceLevel: string;
      keyFocusRo: string;
      keyFocusEn: string;
    };
  };
  goldOutlook: {
    bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    currentPrice?: number;
    summaryRo: string;
    summaryEn: string;
    supportLevel: string;
    resistanceLevel: string;
    macroDriversRo: string;
    macroDriversEn: string;
    expectedMoveRo: string;
    expectedMoveEn: string;
  };
  forexOutlook: {
    bias: string;
    dxySummaryRo: string;
    dxySummaryEn: string;
    eurusd: {
      currentPrice?: number;
      expectedMoveRo: string;
      expectedMoveEn: string;
      supportLevel: string;
      resistanceLevel: string;
    };
    gbpusd: {
      currentPrice?: number;
      expectedMoveRo: string;
      expectedMoveEn: string;
      supportLevel: string;
      resistanceLevel: string;
    };
    usdjpy: {
      currentPrice?: number;
      expectedMoveRo: string;
      expectedMoveEn: string;
      supportLevel: string;
      resistanceLevel: string;
    };
  };
  todayCatalysts: {
    time: string;
    currency: string;
    titleRo: string;
    titleEn: string;
    impact: 'HIGH' | 'MEDIUM' | 'LOW';
    forecast?: string;
    previous?: string;
    whatToExpectRo: string;
    whatToExpectEn: string;
  }[];
}

