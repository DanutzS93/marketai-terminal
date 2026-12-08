/**
 * One-off repair for trade-journal rows whose status, PnL and label contradict each other, e.g.
 * "WIN" with a negative PnL or "TP1 Securizat (+$-61.00)" on a losing trade.
 *
 * The linked signal is the source of truth: a contradicting row takes the signal's realized PnL, a
 * status derived from that PnL and a label matching it (manual close / TP / SL / plain MT5 result).
 * Rows without a signal are made consistent from their own PnL and recorded milestone. Rows that
 * are already coherent are left untouched.
 *
 * It also normalizes stored signals whose riskRewardRatio is negative or non-numeric (legacy
 * "1:-0.2" values) by recomputing the ratio from entry / stop / TP1.
 *
 * Usage:
 *   bun scripts/repair-journal-consistency.ts           # dry run: prints the planned changes
 *   bun scripts/repair-journal-consistency.ts --apply   # writes the repaired users to Supabase
 */
import dotenv from 'dotenv';
dotenv.config();
import { createClient } from '@supabase/supabase-js';

const apply = process.argv.includes('--apply');

function toNumber(value: any): number | undefined {
  if (typeof value !== 'number' || isNaN(value)) return undefined;
  return Math.round(value * 100) / 100;
}

function statusForPnl(pnl: number | undefined): 'WIN' | 'LOSS' | 'BREAKEVEN' {
  if (pnl === undefined || pnl === 0) return 'BREAKEVEN';
  return pnl > 0 ? 'WIN' : 'LOSS';
}

function isManualJournalRow(j: any, signal: any, outcome: string): boolean {
  return (
    j.isManualClose === true ||
    j.closedManually === true ||
    outcome.startsWith('MANUAL_') ||
    (signal && (signal.isManualClose === true || signal.closedManually === true))
  );
}

function buildLabel(outcome: string, pnl: number | undefined, manual: boolean): string {
  if (manual) {
    if (pnl !== undefined && pnl > 0) return `Închis manual cu profit: +$${pnl.toFixed(2)} ✋`;
    if (pnl !== undefined && pnl < 0) return `Închis manual cu pierdere: -$${Math.abs(pnl).toFixed(2)} ✋`;
    return 'Închis manual la BE ($0.00) ✋';
  }
  if (pnl !== undefined && pnl > 0) {
    if (outcome === 'TP3_HIT') return `TP3 Max Hit (+$${pnl.toFixed(2)}) 💎`;
    if (outcome === 'TP2_HIT') return `TP2 Hit (+$${pnl.toFixed(2)}) 🚀`;
    if (outcome === 'TP1_HIT') return `TP1 Securizat (+$${pnl.toFixed(2)}) 🎯`;
    return `MT5 Profit (+$${pnl.toFixed(2)})`;
  }
  if (pnl !== undefined && pnl < 0) {
    if (outcome === 'SL_HIT') return `Stop Loss Hit (-$${Math.abs(pnl).toFixed(2)}) 🛑`;
    return `MT5 Pierdere (-$${Math.abs(pnl).toFixed(2)})`;
  }
  return 'Break-Even ($0.00)';
}

function buildNotes(outcome: string, pnl: number | undefined, manual: boolean, symbol: string, account: string): string {
  const pnlText =
    pnl === undefined || pnl === 0 ? '$0.00' : pnl > 0 ? `+$${pnl.toFixed(2)}` : `-$${Math.abs(pnl).toFixed(2)}`;
  if (manual) {
    return `Închis manual (${symbol})${account ? ` pe ${account}` : ''} cu rezultat ${pnlText}`;
  }
  return `Actualizat prin conexiunea MT5${account ? ` (${account})` : ''} | Outcome: ${outcome || 'MT5'} | P&L: ${pnlText}`;
}

/** Keeps the recorded R magnitude, only its sign is aligned with the realized PnL. */
function signedRr(rr: number | undefined, pnl: number | undefined): number {
  if (pnl === undefined || pnl === 0) return 0;
  const magnitude = rr === undefined || !isFinite(rr) || rr === 0 ? 1 : Math.abs(rr);
  return Math.round((pnl > 0 ? magnitude : -magnitude) * 10) / 10;
}

/** Recompute the displayed R:R from geometry when the stored value is negative or not a number. */
function fixedRiskRewardRatio(sig: any): string | undefined {
  const raw = String(sig.riskRewardRatio ?? '');
  const parsed = Number(raw.replace(/^1:/, ''));
  if (raw && isFinite(parsed) && parsed > 0) return undefined;

  const entry = toNumber(sig.entryPrice);
  const stop = toNumber(sig.stopLoss);
  const tp1 = toNumber(sig.targetPrice1);
  if (!entry || !stop || !tp1) return undefined;
  const risk = Math.abs(entry - stop);
  if (risk <= 0) return undefined;
  return `1:${(Math.abs(tp1 - entry) / risk).toFixed(1)}`;
}

async function main() {
  const supabaseUrl = process.env.SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    console.error('Supabase credentials missing (SUPABASE_URL / SUPABASE_KEY).');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { data: rows, error } = await supabase.from('app_users').select('*');
  if (error || !rows) {
    console.error('Failed to fetch users:', error);
    process.exit(1);
  }

  const totals = { journalRows: 0, journalFixed: 0, signalsFixed: 0, usersSaved: 0, failed: 0 };

  for (const row of rows as any[]) {
    const userData = row.data || {};
    const journal: any[] = Array.isArray(userData.tradeJournal) ? userData.tradeJournal : [];
    const signals: any[] = Array.isArray(userData.signals) ? userData.signals : [];
    const signalById = new Map<string, any>();
    for (const sig of signals) signalById.set(String(sig.id), sig);
    let changed = false;

    // 1. Signals with a negative or non-numeric R:R
    for (const sig of signals) {
      const next = fixedRiskRewardRatio(sig);
      if (!next) continue;
      console.log(` · ${userData.username || row.id} | signal ${sig.id} (${sig.symbol}): R:R "${sig.riskRewardRatio}" -> "${next}"`);
      sig.riskRewardRatio = next;
      totals.signalsFixed++;
      changed = true;
    }

    // 2. Journal rows that contradict themselves or the linked signal
    for (const j of journal) {
      totals.journalRows++;
      const signalId = j.linkedSignalId || (String(j.id || '').startsWith('sig_journal_') ? String(j.id).slice('sig_journal_'.length) : '');
      const signal = signalId ? signalById.get(String(signalId)) : undefined;

      const journalPnl = toNumber(j.pnl);
      const signalPnlRaw = signal ? (toNumber(signal.realizedProfit) ?? toNumber(signal.pnl)) : undefined;
      // A broker report of exactly 0.00 is not trustworthy (the old EA returned it when the deal
      // lookup failed), so it never replaces a real journal result.
      const signalPnl = signalPnlRaw !== undefined && Math.abs(signalPnlRaw) >= 0.01 ? signalPnlRaw : undefined;
      const pnl = signalPnl !== undefined ? signalPnl : journalPnl;
      const n = pnl === undefined ? 0 : pnl;

      const outcome = String(signal?.outcomeStatus || '') ||
        String(j.notes || '').match(/\b(TP1_HIT|TP2_HIT|TP3_HIT|SL_HIT|MANUAL_[A-Z]+)\b/)?.[1] || '';
      const manual = isManualJournalRow(j, signal, outcome);

      const status = statusForPnl(pnl);
      const label = String(j.outcomeLabel || '');
      const account = String(j.notes || '').match(/\((\d{3,})\)/)?.[1] || '';
      const symbol = signal?.symbol || j.symbol || '?';
      const rrStored = toNumber(j.rrAchieved);
      let rrExpected = signedRr(rrStored, pnl);

      // A take-profit close is worth the distance to that TP in R (TP1 = 1.2R) regardless of the
      // position size, so the journal matches the planned ratio instead of PnL / risk budget.
      const isTpOutcome = ['TP1_HIT', 'TP2_HIT', 'TP3_HIT'].includes(outcome);
      if (isTpOutcome && signal && pnl !== undefined && pnl > 0) {
        const entry = toNumber(signal.entryPrice);
        const exit = toNumber(signal.exitPrice);
        const stop = toNumber(signal.stopLoss);
        if (entry && exit && stop) {
          const isBuy = String(signal.type || '').toUpperCase().includes('BUY');
          const risk = Math.abs(entry - stop);
          const move = isBuy ? exit - entry : entry - exit;
          if (risk > 0 && move > 0) rrExpected = Math.round((move / risk) * 10) / 10;
        }
      }

      const labelPnlMatch = label.match(/\(([+-])\$\s*(-?[\d.,]+)\)/);
      const labelPnl = labelPnlMatch
        ? (labelPnlMatch[1] === '-' ? -1 : 1) * Math.abs(parseFloat(labelPnlMatch[2].replace(',', '.')))
        : undefined;

      const problems: string[] = [];
      if (j.status === 'WIN' && n <= 0) problems.push('WIN cu PnL nepozitiv');
      if (j.status === 'LOSS' && n >= 0) problems.push('LOSS cu PnL ne-negativ');
      if (j.status === 'BREAKEVEN' && n !== 0) problems.push('BE cu PnL diferit de 0');
      if (/\(\+\$\s*-/.test(label)) problems.push('etichetă cu semn contrazis');
      if (labelPnl !== undefined && n !== 0 && Math.sign(labelPnl) !== Math.sign(n)) problems.push('eticheta vs PnL');
      if (/TP[123] (Securizat|Max Hit|Atins|Hit)/i.test(label) && n < 0) problems.push('etichetă TP pe pierdere');
      if (/Stop Loss/i.test(label) && n > 0) problems.push('etichetă SL pe profit');
      if (rrStored !== undefined && rrStored !== 0 && n !== 0 && Math.sign(rrStored) !== Math.sign(n)) problems.push('R:R cu semn contrazis');
      if (isTpOutcome && rrStored !== undefined && Math.abs(rrStored - rrExpected) > 0.05) problems.push('R:R nu corespunde distanței la TP');
      if (signalPnl !== undefined && journalPnl !== undefined && Math.abs(signalPnl - journalPnl) > 0.01) {
        problems.push(`PnL ${journalPnl} vs semnal ${signalPnl}`);
      }
      if (!problems.length) continue;

      // A cancelled pending order keeps its wording; only its numbers are aligned.
      const nextLabel = /anulat/i.test(label) ? label : buildLabel(outcome, pnl, manual);
      const nextNotes = /Atingere milestone:|Outcome:/.test(String(j.notes || ''))
        ? buildNotes(outcome, pnl, manual, symbol, account)
        : j.notes;

      const diffs: string[] = [];
      if (pnl !== undefined && j.pnl !== pnl) diffs.push(`pnl ${j.pnl} -> ${pnl}`);
      if (j.status !== status) diffs.push(`status ${j.status} -> ${status}`);
      if (j.outcomeLabel !== nextLabel) diffs.push(`label "${j.outcomeLabel}" -> "${nextLabel}"`);
      if (nextNotes !== j.notes) diffs.push('notes');
      if (rrStored !== rrExpected) diffs.push(`rr ${rrStored} -> ${rrExpected}`);
      if (!diffs.length) continue;

      console.log(
        ` - ${userData.username || row.id} | ${j.id}${signal ? '' : ' (fără semnal)'} [${problems.join('; ')}]\n     ${diffs.join('; ')}`
      );
      if (pnl !== undefined) j.pnl = pnl;
      j.status = status;
      j.outcomeLabel = nextLabel;
      j.notes = nextNotes;
      j.rrAchieved = rrExpected;
      if (manual) {
        j.isManualClose = true;
        j.closedManually = true;
      }
      totals.journalFixed++;
      changed = true;
    }

    if (!changed || !apply) continue;

    const { error: saveErr } = await supabase.from('app_users').update({ data: userData }).eq('id', row.id);
    if (saveErr) {
      totals.failed++;
      console.error(`Failed to save user ${row.id}:`, saveErr);
    } else {
      totals.usersSaved++;
      console.log(`✅ Saved ${userData.username || row.id}.`);
    }
  }

  console.log('\nSummary');
  console.log(` journal rows scanned      : ${totals.journalRows}`);
  console.log(` journal rows ${apply ? 'repaired' : 'to repair'}     : ${totals.journalFixed}`);
  console.log(` signals with bad R:R fixed: ${totals.signalsFixed}`);
  if (apply) {
    console.log(` users saved               : ${totals.usersSaved}`);
    console.log(` users failed              : ${totals.failed}`);
  } else {
    console.log('\nDry run only. Re-run with --apply to write the changes.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
