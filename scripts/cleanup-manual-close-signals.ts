/**
 * One-off repair: trades closed manually (from the dashboard or directly in MT5) under the old
 * EA behaviour stayed stored with firstHitMilestone 'TP1' and outcomeStatus 'TP1_HIT' / 'SL_HIT'.
 * The dashboard and the trade journal therefore counted them as take-profit hits instead of
 * manual closes.
 *
 * This script normalizes those records: firstHitMilestone -> 'MANUAL_CLOSE', outcomeStatus ->
 * MANUAL_PROFIT / MANUAL_LOSS / MANUAL_BE from the realized PnL, and the linked journal entry gets
 * the matching WIN / LOSS / BREAKEVEN status and manual-close label.
 *
 * Only signals that carry manual-close evidence are touched (isManualClose / closedManually,
 * bridgedClosedSignalIds, a MANUAL_* outcome or a manual close reason). Genuine TP1 hits are left
 * alone.
 *
 * Usage:
 *   bun scripts/cleanup-manual-close-signals.ts           # dry run: prints the planned changes
 *   bun scripts/cleanup-manual-close-signals.ts --apply   # writes the repaired users to Supabase
 */
import dotenv from 'dotenv';
dotenv.config();
import { createClient } from '@supabase/supabase-js';

const apply = process.argv.includes('--apply');
const manualReasonPattern = /(închis|inchis)\s+manual|closed\s+manually|manually\s+closed/i;

function pnlOf(value: any): number | undefined {
  if (typeof value !== 'number' || isNaN(value)) return undefined;
  return Math.round(value * 100) / 100;
}

function hasManualEvidence(sig: any, bridgedIds: Set<string>): boolean {
  const reasons = `${sig.cancelReasonRo || ''} ${sig.cancelReasonEn || ''}`;
  return (
    sig.isManualClose === true ||
    sig.closedManually === true ||
    bridgedIds.has(String(sig.id)) ||
    String(sig.outcomeStatus || '').startsWith('MANUAL_') ||
    manualReasonPattern.test(reasons)
  );
}

function outcomeForPnl(pnl: number | undefined): string {
  if (pnl === undefined) return 'MANUAL_CLOSED';
  return pnl > 0 ? 'MANUAL_PROFIT' : pnl < 0 ? 'MANUAL_LOSS' : 'MANUAL_BE';
}

function journalStatusForPnl(pnl: number | undefined): 'WIN' | 'LOSS' | 'BREAKEVEN' {
  if (pnl === undefined || pnl === 0) return 'BREAKEVEN';
  return pnl > 0 ? 'WIN' : 'LOSS';
}

function journalLabelForPnl(pnl: number | undefined): string {
  if (pnl === undefined || pnl === 0) return 'Închis manual la BE ($0.00) ✋';
  return pnl > 0
    ? `Închis manual cu profit: +$${pnl.toFixed(2)} ✋`
    : `Închis manual cu pierdere: -$${Math.abs(pnl).toFixed(2)} ✋`;
}

function journalNotesForPnl(pnl: number | undefined, symbol: string): string {
  if (pnl === undefined || pnl === 0) return `Închis manual (${symbol}) la Break-Even ($0.00)`;
  return pnl > 0
    ? `Închis manual (${symbol}) cu profit: +$${pnl.toFixed(2)}`
    : `Închis manual (${symbol}) cu pierdere: -$${Math.abs(pnl).toFixed(2)}`;
}

async function main() {
  const supabaseUrl = process.env.SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    console.error('Supabase credentials missing (SUPABASE_URL / SUPABASE_KEY).');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { data: users, error } = await supabase.from('app_users').select('*');
  if (error || !users) {
    console.error('Failed to fetch users:', error);
    process.exit(1);
  }

  const totals = {
    scanned: 0,
    repaired: 0,
    journals: 0,
    skippedOpen: 0,
    skippedNoEvidence: 0,
    skippedNoPnl: 0,
    usersSaved: 0,
    failed: 0,
  };

  for (const row of users as any[]) {
    const userData = row.data || {};
    const signals: any[] = Array.isArray(userData.signals) ? userData.signals : [];
    const journal: any[] = Array.isArray(userData.tradeJournal) ? userData.tradeJournal : [];
    const bridgedIds = new Set<string>((userData.bridgedClosedSignalIds || []).map((id: any) => String(id)));
    const changed: any[] = [];

    for (const sig of signals) {
      if (sig.firstHitMilestone !== 'TP1') continue;
      totals.scanned++;

      const isClosed = sig.status === 'CLOSED' || sig.closedAt !== undefined;
      if (!isClosed) {
        totals.skippedOpen++;
        continue;
      }
      if (!hasManualEvidence(sig, bridgedIds)) {
        totals.skippedNoEvidence++;
        continue;
      }

      const pnl = pnlOf(sig.realizedProfit) ?? pnlOf(sig.pnl);
      if (pnl === undefined) totals.skippedNoPnl++;

      const previousOutcome = sig.outcomeStatus;
      const nextOutcome = outcomeForPnl(pnl);
      const symbol = sig.symbol || sig.instrumentId || '?';

      sig.firstHitMilestone = 'MANUAL_CLOSE';
      sig.outcomeStatus = nextOutcome;
      sig.isManualClose = true;
      sig.closedManually = true;
      if (pnl !== undefined) {
        sig.pnl = pnl;
        sig.realizedProfit = pnl;
      }

      const jEntry = journal.find(
        (j: any) => j && (j.linkedSignalId === sig.id || j.id === `sig_journal_${sig.id}`)
      );
      let journalNote = 'journal: none';
      if (jEntry) {
        jEntry.isManualClose = true;
        jEntry.closedManually = true;
        jEntry.status = journalStatusForPnl(pnl);
        jEntry.outcomeLabel = journalLabelForPnl(pnl);
        jEntry.notes = journalNotesForPnl(pnl, symbol);
        if (pnl !== undefined) jEntry.pnl = pnl;
        totals.journals++;
        journalNote = `journal: ${jEntry.status} "${jEntry.outcomeLabel}"`;
      }

      totals.repaired++;
      changed.push({ id: sig.id, symbol, previousOutcome, nextOutcome, pnl });
      console.log(
        ` - ${userData.username || row.username || row.id} | ${sig.id} (${symbol}) ${previousOutcome} -> ${nextOutcome} | PnL ${pnl === undefined ? 'n/a' : `$${pnl.toFixed(2)}`} | ${journalNote}`
      );
    }

    if (changed.length === 0) continue;

    if (!apply) continue;

    const { error: saveErr } = await supabase
      .from('app_users')
      .update({ data: userData })
      .eq('id', row.id);

    if (saveErr) {
      totals.failed++;
      console.error(`Failed to save user ${row.id}:`, saveErr);
    } else {
      totals.usersSaved++;
      console.log(`✅ Saved ${userData.username || row.id} (${changed.length} signals).`);
    }
  }

  console.log('\nSummary');
  console.log(` prior firstHitMilestone=TP1 : ${totals.scanned}`);
  console.log(` signals ${apply ? 'repaired' : 'to repair'}          : ${totals.repaired}`);
  console.log(` journal entries updated     : ${totals.journals}`);
  console.log(` skipped (still open)        : ${totals.skippedOpen}`);
  console.log(` skipped (no manual evidence): ${totals.skippedNoEvidence}`);
  console.log(` repaired without PnL        : ${totals.skippedNoPnl}`);
  if (apply) {
    console.log(` users saved                 : ${totals.usersSaved}`);
    console.log(` users failed                : ${totals.failed}`);
  } else {
    console.log('\nDry run only. Re-run with --apply to write the changes.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
