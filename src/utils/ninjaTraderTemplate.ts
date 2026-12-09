export function getNinjaTraderScript(
  signalsEndpoint: string,
  accountEndpoint: string,
  updateEndpoint: string,
  apiKey: string,
  currentOrigin: string,
  accountName: string = 'Cont 3 (NinjaTrader)'
): string {
  return `#region Using declarations
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Media;
using System.Xml.Serialization;
using System.Net.Http;
using System.Text.RegularExpressions;
using NinjaTrader.Cbi;
using NinjaTrader.Gui;
using NinjaTrader.Gui.Chart;
using NinjaTrader.Gui.Tools;
using NinjaTrader.Data;
using NinjaTrader.NinjaScript;
using NinjaTrader.Core.FloatingPoint;
using NinjaTrader.NinjaScript.Indicators;
#endregion

// =========================================================================================
//  MarketAI NinjaTrader 8 Auto-Trading Bridge v2.47 (Prop Firm & Futures Edition)
//  Self-Contained C# NinjaScript Strategy with Live Risk Guard & Cloud Synchronization
//  Compatible with: NinjaTrader 8, Apex Trader Funding, Topstep, MyFundedFutures, Bulenox
// =========================================================================================

namespace NinjaTrader.NinjaScript.Strategies
{
    public class MarketAI_NinjaTrader_Bridge : Strategy
    {
        #region Private Fields
        private HttpClient httpClient;
        private System.Threading.Timer pollTimer;
        private System.Threading.Timer accountTimer;
        private readonly HashSet<string> processedSignalIds = new HashSet<string>();
        private readonly object lockObj = new object();
        private bool isPolling = false;
        private double lastAccountBalance = 0;
        private double lastAccountEquity = 0;
        private string activeSignalId = "";
        private string activeEntrySignal = "";
        private double activeTp1 = 0;
        private double activeTp2 = 0;
        private bool tp1PartialMode = false;
        private bool runnerTp1Done = false;
        private bool entryReported = false;
        private double strategyUnrealizedPnl = 0;
        private SessionIterator sessionIterator;
        #endregion

        #region Properties & Inputs
        [NinjaScriptProperty]
        [Display(Name = "MarketAI API Key (Bearer Token)", Description = "Your personal API key from MarketAI Settings", Order = 1, GroupName = "1. MarketAI Connection")]
        public string MarketAiApiKey { get; set; }

        [NinjaScriptProperty]
        [Display(Name = "Signals Endpoint URL", Description = "REST API endpoint to fetch active signals", Order = 2, GroupName = "1. MarketAI Connection")]
        public string SignalsUrl { get; set; }

        [NinjaScriptProperty]
        [Display(Name = "Account Sync Endpoint URL", Description = "REST API endpoint to report balance and equity", Order = 3, GroupName = "1. MarketAI Connection")]
        public string AccountUrl { get; set; }

        [NinjaScriptProperty]
        [Display(Name = "Update Endpoint URL", Description = "REST API endpoint to report order fills and status", Order = 4, GroupName = "1. MarketAI Connection")]
        public string UpdateUrl { get; set; }

        [NinjaScriptProperty]
        [Range(1, 100)]
        [Display(Name = "Default Contracts Size", Description = "Number of contracts per trade (e.g. 1 NQ or 2 MNQ)", Order = 5, GroupName = "2. Order Execution")]
        public int ContractsSize { get; set; }

        [NinjaScriptProperty]
        [Display(Name = "Trade Micro Contracts (MNQ/MES/MYM/MGC)", Description = "Automatically map Full Contracts to Micro Contracts for lower risk", Order = 6, GroupName = "2. Order Execution")]
        public bool AutoMapToMicro { get; set; }

        [NinjaScriptProperty]
        [Display(Name = "Order Type Mode", Description = "Limit (Wait for pullback) or Market (Immediate execution)", Order = 7, GroupName = "2. Order Execution")]
        public MarketAiOrderMode OrderMode { get; set; }

        [NinjaScriptProperty]
        [Range(1, 10)]
        [Display(Name = "Polling Interval (Seconds)", Description = "How frequently to check MarketAI cloud for new signals", Order = 8, GroupName = "3. Automation & Timers")]
        public int PollIntervalSeconds { get; set; }

        [NinjaScriptProperty]
        [Display(Name = "Enable Smart Trailing Stop", Description = "Trail stop behind price once trade goes into profit", Order = 9, GroupName = "4. Risk Management")]
        public bool EnableTrailingStop { get; set; }

        [NinjaScriptProperty]
        [Range(10, 500)]
        [Display(Name = "Trailing Stop (Ticks)", Description = "Trailing stop distance in ticks (e.g. 80 ticks = 20 points NQ)", Order = 10, GroupName = "4. Risk Management")]
        public int TrailingStopTicks { get; set; }

        [NinjaScriptProperty]
        [Display(Name = "Auto Break-Even at TP1", Description = "Move Stop Loss to Entry when Target 1 is reached", Order = 11, GroupName = "4. Risk Management")]
        public bool AutoBreakEven { get; set; }

        [NinjaScriptProperty]
        [Display(Name = "Account Slot Identifier", Description = "MarketAI account slot identifier (e.g. Cont 1, Cont 2, Cont 3)", Order = 12, GroupName = "1. MarketAI Connection")]
        public string AccountSlotName { get; set; }
        #endregion

        public enum MarketAiOrderMode
        {
            RespectSignalOrderType,
            ForceMarketImmediate,
            ForceLimitOrder
        }

        protected override void OnStateChange()
        {
            if (State == State.SetDefaults)
            {
                Description                                 = "MarketAI NinjaTrader 8 Auto-Trading Bridge for " + "${accountName}" + " with Real-Time Risk Rules & Account Synchronization";
                Name                                        = "MarketAI_NinjaTrader_Bridge";
                Calculate                                   = Calculate.OnPriceChange;
                EntriesPerDirection                         = 1;
                EntryHandling                               = EntryHandling.AllEntries;
                IsExitOnSessionCloseStrategy                = false;
                ExitOnSessionCloseSeconds                   = 30;
                IsFillLimitOnTouch                          = false;
                MaximumBarsLookBack                         = MaximumBarsLookBack.TwoHundredFiftySix;
                OrderFillResolution                         = OrderFillResolution.Standard;
                Slippage                                    = 2;
                StartBehavior                               = StartBehavior.WaitUntilFlat;
                TimeInForce                                 = TimeInForce.Day;
                TraceOrders                                 = false;
                RealtimeErrorHandling                       = RealtimeErrorHandling.StopCancelClose;
                StopTargetHandling                          = StopTargetHandling.PerEntryExecution;
                BarsRequiredToTrade                         = 5;
                IsInstantiatedOnEachOptimizationIteration   = false;

                // Default Parameters
                MarketAiApiKey        = "${apiKey}";
                AccountSlotName      = "${accountName}";
                SignalsUrl           = "${signalsEndpoint}";
                AccountUrl           = "${accountEndpoint}";
                UpdateUrl           = "${updateEndpoint}";
                ContractsSize        = 1;
                AutoMapToMicro       = false;
                OrderMode            = MarketAiOrderMode.RespectSignalOrderType;
                PollIntervalSeconds  = 2;
                EnableTrailingStop   = false;
                TrailingStopTicks    = 80;
                AutoBreakEven        = false;
            }
            else if (State == State.Configure)
            {
                // HttpClient with custom headers
                httpClient = new HttpClient();
                httpClient.Timeout = TimeSpan.FromSeconds(5);
                if (!string.IsNullOrEmpty(MarketAiApiKey))
                {
                    httpClient.DefaultRequestHeaders.Remove("Authorization");
                    httpClient.DefaultRequestHeaders.Add("Authorization", "Bearer " + MarketAiApiKey);
                }
            }
            else if (State == State.DataLoaded)
            {
                Print(string.Format("[MarketAI Bridge] Initialized on {0}. Polling every {1}s from: {2}", 
                    Instrument.FullName, PollIntervalSeconds, SignalsUrl));

                // Session-aware day boundary (futures sessions start the previous evening)
                sessionIterator = new SessionIterator(Bars);

                // Start polling timer
                pollTimer = new System.Threading.Timer(OnPollTimerCallback, null, 1000, PollIntervalSeconds * 1000);

                // Start account sync timer (every 2 seconds for responsive PnL updates)
                accountTimer = new System.Threading.Timer(OnAccountSyncTimerCallback, null, 1000, 2000);
            }
            else if (State == State.Terminated)
            {
                if (pollTimer != null)
                {
                    pollTimer.Dispose();
                    pollTimer = null;
                }
                if (accountTimer != null)
                {
                    accountTimer.Dispose();
                    accountTimer = null;
                }
                if (httpClient != null)
                {
                    httpClient.Dispose();
                    httpClient = null;
                }
                Print("[MarketAI Bridge] Strategy stopped and timers released.");
            }
        }

        protected override void OnBarUpdate()
        {
            if (BarsInProgress != 0 || CurrentBar < BarsRequiredToTrade)
                return;

            // Strategy-only unrealized P&L, same scope as the realized P&L reported to MarketAI,
            // so a position opened manually on the account cannot affect the daily figure.
            // Refreshed on every price change, since Calculate = Calculate.OnPriceChange is the
            // strategy's existing default (set in State.SetDefaults) and is left untouched.
            strategyUnrealizedPnl = Position.MarketPosition != MarketPosition.Flat
                ? Position.GetUnrealizedProfitLoss(PerformanceUnit.Currency, Close[0])
                : 0;

            // 80% mode (same as MT5): at TP1 close 80% of the position and move the stop to entry,
            // the rest runs to TP2. With a single contract the position stays whole and only the
            // stop moves to Break-Even, so no partial close is reported.
            if (Position.MarketPosition != MarketPosition.Flat && tp1PartialMode && !runnerTp1Done && activeTp1 > 0)
            {
                bool tp1Reached = Position.MarketPosition == MarketPosition.Long
                    ? High[0] >= activeTp1
                    : Low[0] <= activeTp1;

                if (tp1Reached)
                {
                    runnerTp1Done = true;
                    bool didPartial = false;

                    if (Position.Quantity >= 2)
                    {
                        int partialQty = (int)Math.Floor(Position.Quantity * 0.8);
                        if (partialQty < 1) partialQty = 1;
                        if (partialQty >= Position.Quantity) partialQty = Position.Quantity - 1;

                        if (Position.MarketPosition == MarketPosition.Long)
                            ExitLong(partialQty, "MarketAI_TP1_Partial", activeEntrySignal);
                        else
                            ExitShort(partialQty, "MarketAI_TP1_Partial", activeEntrySignal);

                        didPartial = true;
                    }

                    SetStopLoss(activeEntrySignal, CalculationMode.Price, Position.AveragePrice, false);
                    Print(string.Format("[MarketAI Bridge] TP1 reached on {0} for Signal {1}: stop moved to Break-Even {2}",
                        Instrument.FullName, activeSignalId, Position.AveragePrice));

                    if (didPartial && !string.IsNullOrEmpty(activeSignalId))
                        NotifyServerRunnerPartial(activeSignalId, activeTp1);
                }
            }

            // Trailing Stop Logic during live position
            if (Position.MarketPosition != MarketPosition.Flat && EnableTrailingStop)
            {
                double tickSize = Instrument.MasterInstrument.TickSize;
                double trailDistance = TrailingStopTicks * tickSize;

                if (Position.MarketPosition == MarketPosition.Long)
                {
                    double proposedStop = High[0] - trailDistance;
                    if (proposedStop > Position.AveragePrice)
                    {
                        SetStopLoss("MarketAI_Long", CalculationMode.Price, proposedStop, false);
                    }
                }
                else if (Position.MarketPosition == MarketPosition.Short)
                {
                    double proposedStop = Low[0] + trailDistance;
                    if (proposedStop < Position.AveragePrice)
                    {
                        SetStopLoss("MarketAI_Short", CalculationMode.Price, proposedStop, false);
                    }
                }
            }
        }

        protected override void OnPositionUpdate(Position position, double averagePrice, int quantity, MarketPosition marketPosition)
        {
            // The entry is live only now, so the signal leaves the pending state at this point.
            if (position.Instrument == Instrument && marketPosition != MarketPosition.Flat && !entryReported && !string.IsNullOrEmpty(activeSignalId))
            {
                entryReported = true;
                NotifyServerEntryFilled(activeSignalId);
            }

            // Only a filled entry can close. A working Limit / Stop never filled, so it is
            // cancelled by the cancel path and must not be reported as a closed trade here.
            if (position.Instrument == Instrument && marketPosition == MarketPosition.Flat && entryReported && !string.IsNullOrEmpty(activeSignalId))
            {
                double realizedPnL = 0;
                double exitPrice = 0;
                // Account has no Trades collection: the strategy trade collection is the only source.
                var strategyTrades = SystemPerformance.AllTrades;
                if (strategyTrades.Count > 0)
                {
                    Trade lastTrade = strategyTrades[strategyTrades.Count - 1];
                    realizedPnL = lastTrade.ProfitCurrency - (lastTrade.Commission > 0 ? lastTrade.Commission : 0);
                    // Trade has no ExitPrice member: the exit price lives on the exit execution.
                    exitPrice = lastTrade.Exit != null ? lastTrade.Exit.Price : 0;
                }

                string outcome = realizedPnL > 0.01 ? "TP1_HIT" : (realizedPnL < -0.01 ? "SL_HIT" : "BREAKEVEN");
                NotifyServerOrderClosed(activeSignalId, outcome, realizedPnL, exitPrice);
                activeSignalId = "";
                activeEntrySignal = "";
                activeTp1 = 0;
                activeTp2 = 0;
                tp1PartialMode = false;
                runnerTp1Done = false;
                entryReported = false;
            }
        }

        #region Background Polling & Execution
        // Today's P&L (realized on trades closed today + unrealized on open positions),
        // reported to MarketAI so the stopTradingOnLoss rule uses the platform's own figure.
        // Trading-session day from the chart's session template, so an overnight futures
        // session is one day (like MT5's broker-day bar) instead of two calendar days.
        private bool TryGetTradingDayKey(DateTime localTime, out DateTime dayKey)
        {
            dayKey = localTime.Date;
            try
            {
                if (sessionIterator != null)
                {
                    dayKey = sessionIterator.GetTradingDay(localTime).Date;
                    return true;
                }
            }
            catch { }
            return false;
        }

        private double GetTodayProfit()
        {
            DateTime earliestSessionTrade = DateTime.Now.AddDays(-2);
            var recentTrades = new List<Trade>();

            try
            {
                var trades = SystemPerformance.AllTrades;
                for (int i = trades.Count - 1; i >= 0; i--)
                {
                    // AllTrades is chronological: nothing older can belong to the current session
                    if (trades[i].Exit.Time < earliestSessionTrade)
                        break;
                    recentTrades.Add(trades[i]);
                }
            }
            catch { }

            // One day boundary for the whole figure: session days only if every timestamp
            // resolves, otherwise the calendar date for all of them.
            DateTime todayKey;
            bool useSessionDays = TryGetTradingDayKey(DateTime.Now, out todayKey);
            var exitDays = new List<DateTime>();

            if (useSessionDays)
            {
                foreach (var trade in recentTrades)
                {
                    DateTime exitDay;
                    if (!TryGetTradingDayKey(trade.Exit.Time, out exitDay))
                    {
                        useSessionDays = false;
                        exitDays.Clear();
                        break;
                    }
                    exitDays.Add(exitDay);
                }
            }

            if (!useSessionDays)
            {
                todayKey = DateTime.Now.Date;
                exitDays.Clear();
                foreach (var trade in recentTrades)
                    exitDays.Add(trade.Exit.Time.Date);
            }

            double total = 0;
            for (int i = 0; i < recentTrades.Count; i++)
            {
                if (exitDays[i] == todayKey)
                    total += recentTrades[i].ProfitCurrency - (recentTrades[i].Commission > 0 ? recentTrades[i].Commission : 0);
            }

            // Strategy-scoped floating P&L (set in OnBarUpdate), never the account-wide figure.
            total += strategyUnrealizedPnl;

            return total;
        }

        private void OnPollTimerCallback(object state)
        {
            lock (lockObj)
            {
                if (isPolling) return;
                isPolling = true;
            }

            try
            {
                string instrumentName = Instrument.MasterInstrument.Name.ToUpper();
                double todayProfit = GetTodayProfit();
                string url = string.Format(
                    System.Globalization.CultureInfo.InvariantCulture,
                    "{0}?apiKey={1}&instrument={2}&todayProfit={3}",
                    SignalsUrl,
                    Uri.EscapeDataString(MarketAiApiKey),
                    Uri.EscapeDataString(instrumentName),
                    todayProfit.ToString("F2", System.Globalization.CultureInfo.InvariantCulture));

                var request = new HttpRequestMessage(HttpMethod.Get, url);
                if (!string.IsNullOrEmpty(MarketAiApiKey))
                {
                    request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", MarketAiApiKey);
                }

                HttpResponseMessage response = httpClient.SendAsync(request).GetAwaiter().GetResult();
                if (response.IsSuccessStatusCode)
                {
                    string json = response.Content.ReadAsStringAsync().GetAwaiter().GetResult();
                    ProcessSignalsJson(json);
                }
            }
            catch (Exception ex)
            {
                // Silently ignore transient network glitches, log on debug
            }
            finally
            {
                lock (lockObj)
                {
                    isPolling = false;
                }
            }
        }

        private void ProcessSignalsJson(string json)
        {
            if (string.IsNullOrEmpty(json)) return;

            // Extract placed_ids to keep local cache in sync with server
            MatchCollection placedMatches = Regex.Matches(json, "\\"placed_ids\\"\\s*:\\s*\\[(.*?)\\]");
            if (placedMatches.Count > 0)
            {
                string idsStr = placedMatches[0].Groups[1].Value;
                foreach (Match m in Regex.Matches(idsStr, "\\"([^\\"]+)\\""))
                {
                    processedSignalIds.Add(m.Groups[1].Value);
                }
            }

            // Check for cancelled/closed signal IDs to close live market position or cancel orders in NinjaTrader
            MatchCollection cancelMatches = Regex.Matches(json, "\\\"cancelled_ids\\\"\\s*:\\s*\\[(.*?)\\]");
            if (cancelMatches.Count > 0)
            {
                string cancelIdsStr = cancelMatches[0].Groups[1].Value;
                bool shouldCancelOrClose = false;

                if (!string.IsNullOrEmpty(activeSignalId) && activeSignalId.Length >= 6 && cancelIdsStr.Contains("\"" + activeSignalId + "\""))
                    shouldCancelOrClose = true;

                if (!shouldCancelOrClose)
                {
                    foreach (string procId in processedSignalIds)
                    {
                        if (!string.IsNullOrEmpty(procId) && procId.Length >= 6 && cancelIdsStr.Contains("\"" + procId + "\""))
                        {
                            shouldCancelOrClose = true;
                            break;
                        }
                    }
                }

                if (shouldCancelOrClose)
                {
                    ChartControl?.Dispatcher?.InvokeAsync(() =>
                    {
                        // 1. Close open market position if any
                        if (Position.MarketPosition != MarketPosition.Flat)
                        {
                            Print(string.Format("[MarketAI Bridge] Closing Position on {0} for Signal {1} via Web Terminal cancel command!", 
                                Instrument.FullName, activeSignalId));
                            if (Position.MarketPosition == MarketPosition.Long)
                                ExitLong("MarketAI_Long");
                            else if (Position.MarketPosition == MarketPosition.Short)
                                ExitShort("MarketAI_Short");
                        }

                        // 2. Cancel any pending working orders (Limit / Stop)
                        if (Account != null && Account.Orders != null)
                        {
                            foreach (Order ord in Account.Orders)
                            {
                                if (ord != null && ord.Instrument == Instrument && (ord.OrderState == OrderState.Working || ord.OrderState == OrderState.Accepted))
                                {
                                    Print(string.Format("[MarketAI Bridge] Cancelling unactivated pending order {0} on {1} (Cancelled by 23:00 / Invalidation)!", ord.OrderId, Instrument.FullName));
                                    Account.Cancel(new[] { ord });
                                }
                            }
                        }

                        if (!string.IsNullOrEmpty(activeSignalId))
                        {
                            NotifyServerOrderClosed(activeSignalId, "CANCELLED", 0.0, 0.0);
                        }
                        activeSignalId = "";
                        activeEntrySignal = "";
                        activeTp1 = 0;
                        activeTp2 = 0;
                        tp1PartialMode = false;
                        runnerTp1Done = false;
                        entryReported = false;
                    });
                }
            }

            // Sync live risk rules and symbol-specific trailing stop ticks
            int riskIdx = json.IndexOf("\"riskRules\"");
            if (riskIdx >= 0)
            {
                string trailingStopStr = ExtractJsonString(json, "trailingStop");
                if (!string.IsNullOrEmpty(trailingStopStr))
                    EnableTrailingStop = (trailingStopStr.ToLower() == "true");

                string autoBreakEvenStr = ExtractJsonString(json, "autoBreakEven");
                if (!string.IsNullOrEmpty(autoBreakEvenStr))
                    AutoBreakEven = (autoBreakEvenStr.ToLower() == "true");

                string instName = Instrument.MasterInstrument.Name.ToUpper();
                double tickSz = Instrument.MasterInstrument.TickSize;
                double assetPts = 0;

                if (instName.Contains("NQ") || instName.Contains("MNQ"))
                    assetPts = ExtractJsonDouble(json, "NQ_F");
                else if (instName.Contains("ES") || instName.Contains("MES"))
                    assetPts = ExtractJsonDouble(json, "ES_F");
                else if (instName.Contains("GC") || instName.Contains("MGC"))
                    assetPts = ExtractJsonDouble(json, "GC_F");
                else if (instName.Contains("YM") || instName.Contains("MYM"))
                {
                    assetPts = ExtractJsonDouble(json, "YM_F");
                    if (assetPts == 0) assetPts = ExtractJsonDouble(json, "DOW_JONES");
                }
                else if (instName.Contains("6E"))
                    assetPts = ExtractJsonDouble(json, "EURUSD") * 0.0001;
                else if (instName.Contains("6B"))
                    assetPts = ExtractJsonDouble(json, "GBPUSD") * 0.0001;
                else if (instName.Contains("6J"))
                    assetPts = ExtractJsonDouble(json, "USDJPY") * 0.01;

                if (assetPts > 0 && tickSz > 0)
                {
                    TrailingStopTicks = (int)Math.Round(assetPts / tickSz);
                }
            }

            // Extract signals array items
            int signalsIndex = json.IndexOf("\\"signals\\"");
            if (signalsIndex < 0) return;

            // Regex match each JSON signal object
            MatchCollection signalBlocks = Regex.Matches(json, "\\{[^{}]*?\\\"signal_id\\\"\\s*:\\s*\\\"([^\\\"]+)\\\"[^{}]*?\\}");
            foreach (Match block in signalBlocks)
            {
                string item = block.Value;
                string sigId = ExtractJsonString(item, "signal_id");
                if (string.IsNullOrEmpty(sigId) || processedSignalIds.Contains(sigId))
                    continue;

                string symbol = ExtractJsonString(item, "symbol");
                string action = ExtractJsonString(item, "action").ToUpper();
                double entry = ExtractJsonDouble(item, "entry");
                double sl = ExtractJsonDouble(item, "sl");
                double tp1 = ExtractJsonDouble(item, "tp1");
                double tp2 = ExtractJsonDouble(item, "tp2");
                bool tp1PartialBe = ExtractJsonBool(item, "tp1PartialBe");

                if (!IsSymbolMatchingThisChart(symbol))
                    continue;

                // Dispatch order execution to NinjaTrader chart thread
                ChartControl?.Dispatcher?.InvokeAsync(() =>
                {
                    ExecuteMarketAiSignal(sigId, symbol, action, entry, sl, tp1, tp2, tp1PartialBe);
                });
            }
        }

        private bool IsSymbolMatchingThisChart(string signalSymbol)
        {
            string chartInst = Instrument.MasterInstrument.Name.ToUpper();
            string sig = (signalSymbol ?? "").ToUpper();

            if (chartInst == sig) return true;

            // Gold mapping - Strictly separate Gold Futures (GC/MGC) from Gold Spot (XAUUSD)
            bool sigIsGoldFutures = sig.Contains("GC") || sig.Contains("GOLD.F") || sig.Contains("MGC");
            bool chartIsGoldFutures = chartInst.Contains("GC") || chartInst.Contains("MGC");
            if (sigIsGoldFutures) return chartIsGoldFutures;
            if (sig.Contains("GOLD") || sig.Contains("XAU")) return (!chartIsGoldFutures && (chartInst.Contains("XAU") || chartInst.Contains("GOLD")));

            // Nasdaq mapping - Strictly separate Nasdaq Futures (NQ/MNQ) from Nasdaq Spot (NAS100/US100)
            bool sigIsNasFutures = sig.Contains("NQ") || sig.Contains("NAS.F") || sig.Contains("NAS100.F") || sig.Contains("MNQ");
            bool chartIsNasFutures = chartInst.Contains("NQ") || chartInst.Contains("MNQ");
            if (sigIsNasFutures) return chartIsNasFutures;
            if (sig.Contains("NAS") || sig.Contains("US100") || sig.Contains("USTEC")) return (!chartIsNasFutures && (chartInst.Contains("NAS") || chartInst.Contains("US100")));

            // S&P 500 mapping - Strictly separate S&P 500 Futures (ES/MES) from S&P 500 Spot (SPX/US500)
            bool sigIsSpxFutures = sig.Contains("ES") || sig.Contains("SPX.F") || sig.Contains("US500.F") || sig.Contains("MES");
            bool chartIsSpxFutures = chartInst.Contains("ES") || chartInst.Contains("MES");
            if (sigIsSpxFutures) return chartIsSpxFutures;
            if (sig.Contains("SP500") || sig.Contains("US500") || sig.Contains("SPX")) return (!chartIsSpxFutures && (chartInst.Contains("SP500") || chartInst.Contains("US500") || chartInst.Contains("SPX")));

            // Dow Jones mapping
            if ((chartInst.Contains("YM") || chartInst.Contains("MYM")) && (sig.Contains("DOW") || sig.Contains("US30") || sig.Contains("YM") || sig.Contains("DJ30")))
                return true;

            // Forex mapping
            if (chartInst.Contains("6E") && sig.Contains("EURUSD")) return true;
            if (chartInst.Contains("6B") && sig.Contains("GBPUSD")) return true;
            if (chartInst.Contains("6J") && sig.Contains("USDJPY")) return true;
            if (chartInst.Replace("/", "").Contains(sig.Replace("/", ""))) return true;

            return false;
        }

        private void ExecuteMarketAiSignal(string sigId, string symbol, string action, double entry, double sl, double tp1, double tp2, bool tp1PartialBe)
        {
            if (processedSignalIds.Contains(sigId)) return;
            processedSignalIds.Add(sigId);
            activeSignalId = sigId;
            entryReported = false;
            runnerTp1Done = false;
            activeTp1 = tp1;
            activeTp2 = tp2;
            // 80% at TP1 + stop to Break-Even, then the runner goes to TP2. Full close mode keeps TP1.
            tp1PartialMode = tp1PartialBe;

            int qty = ContractsSize;
            double tickSize = Instrument.MasterInstrument.TickSize;

            Print(string.Format("[MarketAI Bridge] Executing Signal {0} | {1} {2} @ {3} (SL: {4}, TP1: {5}, TP2: {6}, 80%TP1: {7})", 
                sigId, action, Instrument.FullName, entry, sl, tp1, tp2, tp1PartialMode));

            bool isBuy = action.Contains("BUY");
            bool isLimit = action.Contains("LIMIT") || OrderMode == MarketAiOrderMode.ForceLimitOrder;
            bool isStop = action.Contains("STOP");
            string entrySignal = isBuy ? "MarketAI_Long" : "MarketAI_Short";
            activeEntrySignal = entrySignal;

            // Set targets and stops tied to specific entry signal name for PerEntryExecution
            if (sl > 0)
            {
                SetStopLoss(entrySignal, CalculationMode.Price, sl, false);
            }
            // Runner mode aims at TP2; the TP1 partial is managed in OnBarUpdate.
            double finalTarget = tp1PartialMode && tp2 > 0 ? tp2 : tp1;
            if (finalTarget > 0)
            {
                SetProfitTarget(entrySignal, CalculationMode.Price, finalTarget);
            }

            if (OrderMode == MarketAiOrderMode.ForceMarketImmediate)
            {
                isLimit = false;
                isStop = false;
            }

            bool isPendingOrder = (isLimit || isStop) && entry > 0;

            if (isBuy)
            {
                if (isLimit && entry > 0)
                    EnterLongLimit(0, true, qty, entry, entrySignal);
                else if (isStop && entry > 0)
                    EnterLongStopMarket(0, true, qty, entry, entrySignal);
                else
                    EnterLong(0, qty, entrySignal);
            }
            else
            {
                if (isLimit && entry > 0)
                    EnterShortLimit(0, true, qty, entry, entrySignal);
                else if (isStop && entry > 0)
                    EnterShortStopMarket(0, true, qty, entry, entrySignal);
                else
                    EnterShort(0, qty, entrySignal);
            }

            // Report execution to MarketAI Cloud
            NotifyServerOrderPlaced(sigId, action, entry, sl, finalTarget, isPendingOrder);
        }

        private void NotifyServerOrderPlaced(string sigId, string action, double entry, double sl, double tp, bool isPendingOrder)
        {
            Task.Run(async () =>
            {
                try
                {
                    // A working Limit / Stop is pending, not running: the entry is live only after the fill.
                    string newStatus = isPendingOrder ? "ACTIVE" : "RUNNING";
                    string newOutcome = isPendingOrder ? "PENDING" : "RUNNING";
                    string newMilestone = isPendingOrder ? "PENDING_PLACED" : "ENTRY";

                    string jsonBody = string.Format(
                        System.Globalization.CultureInfo.InvariantCulture,
                        "{{\\"signal_id\\":\\"{0}\\",\\"status\\":\\"{1}\\",\\"outcomeStatus\\":\\"{2}\\",\\"milestone\\":\\"{3}\\",\\"accountNumber\\":\\"{4}\\",\\"accountServer\\":\\"NinjaTrader 8\\",\\"accountCompany\\":\\"{5}\\",\\"accountBalance\\":{6},\\"equity\\":{7}}}",
                        sigId,
                        newStatus,
                        newOutcome,
                        newMilestone,
                        Account != null ? Account.Name : "",
                        GetConnectionName(),
                        Account != null ? Account.Get(AccountItem.CashValue, Currency.UsDollar) : 0,
                        Account != null ? Account.Get(AccountItem.NetLiquidation, Currency.UsDollar) : 0
                    );

                    var content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
                    var request = new HttpRequestMessage(HttpMethod.Post, UpdateUrl) { Content = content };
                    if (!string.IsNullOrEmpty(MarketAiApiKey))
                        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", MarketAiApiKey);

                    await httpClient.SendAsync(request);
                }
                catch { }
            });
        }

        // The working order became a live position: report the entry and leave PENDING.
        private void NotifyServerEntryFilled(string sigId)
        {
            Task.Run(async () =>
            {
                try
                {
                    double cash = Account != null ? Account.Get(AccountItem.CashValue, Currency.UsDollar) : 0;
                    double equity = Account != null ? Account.Get(AccountItem.NetLiquidation, Currency.UsDollar) : 0;

                    string jsonBody = string.Format(
                        System.Globalization.CultureInfo.InvariantCulture,
                        "{{\\"signal_id\\":\\"{0}\\",\\"status\\":\\"RUNNING\\",\\"outcomeStatus\\":\\"RUNNING\\",\\"milestone\\":\\"ENTRY\\",\\"accountNumber\\":\\"{1}\\",\\"accountServer\\":\\"NinjaTrader 8\\",\\"accountBalance\\":{2},\\"equity\\":{3}}}",
                        sigId,
                        Account != null ? Account.Name : "",
                        cash,
                        equity
                    );

                    var content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
                    var request = new HttpRequestMessage(HttpMethod.Post, UpdateUrl) { Content = content };
                    if (!string.IsNullOrEmpty(MarketAiApiKey))
                        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", MarketAiApiKey);

                    await httpClient.SendAsync(request);
                }
                catch { }
            });
        }

        // 80% is closed at TP1 and the stop sits on the entry: the rest runs to TP2.
        private void NotifyServerRunnerPartial(string sigId, double exitPrice)
        {
            Task.Run(async () =>
            {
                try
                {
                    double cash = Account != null ? Account.Get(AccountItem.CashValue, Currency.UsDollar) : 0;
                    double equity = Account != null ? Account.Get(AccountItem.NetLiquidation, Currency.UsDollar) : 0;

                    string jsonBody = string.Format(
                        System.Globalization.CultureInfo.InvariantCulture,
                        "{{\\"signal_id\\":\\"{0}\\",\\"status\\":\\"RUNNING\\",\\"outcomeStatus\\":\\"RUNNING\\",\\"milestone\\":\\"TP1_PARTIAL_BE\\",\\"exitPrice\\":{1},\\"accountNumber\\":\\"{2}\\",\\"accountServer\\":\\"NinjaTrader 8\\",\\"accountBalance\\":{3},\\"equity\\":{4}}}",
                        sigId,
                        exitPrice.ToString("F5", System.Globalization.CultureInfo.InvariantCulture),
                        Account != null ? Account.Name : "",
                        cash,
                        equity
                    );

                    var content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
                    var request = new HttpRequestMessage(HttpMethod.Post, UpdateUrl) { Content = content };
                    if (!string.IsNullOrEmpty(MarketAiApiKey))
                        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", MarketAiApiKey);

                    await httpClient.SendAsync(request);
                }
                catch { }
            });
        }

        private void NotifyServerOrderClosed(string sigId, string outcome, double pnl, double exitPrice)
        {
            Task.Run(async () =>
            {
                try
                {
                    double cash = Account != null ? Account.Get(AccountItem.CashValue, Currency.UsDollar) : 0;
                    double equity = Account != null ? Account.Get(AccountItem.NetLiquidation, Currency.UsDollar) : 0;

                    string jsonBody = string.Format(
                        System.Globalization.CultureInfo.InvariantCulture,
                        "{{\\"signal_id\\":\\"{0}\\",\\"status\\":\\"CLOSED\\",\\"outcomeStatus\\":\\"{1}\\",\\"milestone\\":\\"CLOSED\\",\\"pnl\\":{2},\\"profit\\":{2},\\"exitPrice\\":{3},\\"accountNumber\\":\\"{4}\\",\\"accountServer\\":\\"NinjaTrader 8\\",\\"accountCompany\\":\\"{5}\\",\\"accountBalance\\":{6},\\"equity\\":{7}}}",
                        sigId,
                        outcome,
                        pnl.ToString("F2", System.Globalization.CultureInfo.InvariantCulture),
                        exitPrice.ToString("F2", System.Globalization.CultureInfo.InvariantCulture),
                        Account != null ? Account.Name : "",
                        GetConnectionName(),
                        cash.ToString("F2", System.Globalization.CultureInfo.InvariantCulture),
                        equity.ToString("F2", System.Globalization.CultureInfo.InvariantCulture)
                    );

                    var content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
                    var request = new HttpRequestMessage(HttpMethod.Post, UpdateUrl) { Content = content };
                    if (!string.IsNullOrEmpty(MarketAiApiKey))
                        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", MarketAiApiKey);

                    await httpClient.SendAsync(request);
                }
                catch { }
            });
        }
        #endregion

        #region Account Live Synchronization
        private void OnAccountSyncTimerCallback(object state)
        {
            if (Account == null || httpClient == null || string.IsNullOrEmpty(AccountUrl)) return;

            try
            {
                double cash = Account.Get(AccountItem.CashValue, Currency.UsDollar);
                double realizedPnL = Account.Get(AccountItem.RealizedProfitLoss, Currency.UsDollar);
                double unrealizedPnL = Account.Get(AccountItem.UnrealizedProfitLoss, Currency.UsDollar);
                // Equity is the account net liquidation value, not the buying power.
                double equity = Account.Get(AccountItem.NetLiquidation, Currency.UsDollar);

                // Sync if balance changed or every few intervals
                lastAccountBalance = cash;
                lastAccountEquity = equity;

                string jsonBody = string.Format(
                    System.Globalization.CultureInfo.InvariantCulture,
                    "{{\\"accountNumber\\":\\"{0}\\",\\"accountName\\":\\"{0}\\",\\"accountServer\\":\\"{1}\\",\\"accountCompany\\":\\"{2}\\",\\"accountCurrency\\":\\"USD\\",\\"accountBalance\\":{3},\\"equity\\":{4},\\"realizedPnL\\":{5},\\"unrealizedPnL\\":{6}}}",
                    Account.Name,
                    "NinjaTrader 8 (" + GetConnectionName() + ")",
                    GetConnectionName(),
                    cash.ToString("F2", System.Globalization.CultureInfo.InvariantCulture),
                    equity.ToString("F2", System.Globalization.CultureInfo.InvariantCulture),
                    realizedPnL.ToString("F2", System.Globalization.CultureInfo.InvariantCulture),
                    unrealizedPnL.ToString("F2", System.Globalization.CultureInfo.InvariantCulture)
                );

                var content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
                var request = new HttpRequestMessage(HttpMethod.Post, AccountUrl) { Content = content };
                if (!string.IsNullOrEmpty(MarketAiApiKey))
                    request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", MarketAiApiKey);

                httpClient.SendAsync(request).GetAwaiter().GetResult();
            }
            catch { }
        }
        #endregion

        // Account has no ConnectionName member: the connection name is Connection.Options.Name.
        private string GetConnectionName()
        {
            try
            {
                if (Account != null && Account.Connection != null && Account.Connection.Options != null)
                    return Account.Connection.Options.Name;
            }
            catch { }
            return "NinjaTrader";
        }

        #region JSON Helper Parsers (Zero External Dependencies)
        private string ExtractJsonString(string json, string key)
        {
            var match = Regex.Match(json, "\\\"" + key + "\\\"\\s*:\\s*\\\"([^\\\"]*)\\\"");
            return match.Success ? match.Groups[1].Value : "";
        }

        private bool ExtractJsonBool(string json, string key)
        {
            var match = Regex.Match(json, "\\\"" + key + "\\\"\\s*:\\s*(true|false)");
            return match.Success && match.Groups[1].Value.ToLower() == "true";
        }

        private double ExtractJsonDouble(string json, string key)
        {
            var match = Regex.Match(json, "\\\"" + key + "\\\"\\s*:\\s*([0-9.-]+)");
            if (match.Success && double.TryParse(match.Groups[1].Value, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double val))
                return val;
            return 0;
        }
        #endregion
    }
}
`;
}
