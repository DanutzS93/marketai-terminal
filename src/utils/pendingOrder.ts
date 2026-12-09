import { symbolsMatch } from './signalUtils';

/** The broker snapshot that the EA reports (positions and pending orders). */
export type BrokerSnapshot = { mt5OpenPositions?: any[]; mt5OpenOrders?: any[] } | null | undefined;

/**
 * True when the broker reports a live position for this signal.
 * A position with a signal id belongs only to that signal. A position without a signal id is
 * matched by its symbol: it still proves that the entry is live.
 */
export function hasBrokerPosition(user: BrokerSnapshot, sig: any): boolean {
  if (!sig) return false;
  const positions = Array.isArray(user?.mt5OpenPositions) ? user!.mt5OpenPositions : [];
  const id = String(sig.id ?? '');
  return positions.some((p: any) => {
    if (!p) return false;
    const posSignalId = String(p.signalId || p.signal_id || '');
    if (posSignalId) return posSignalId === id;
    return Boolean(p.symbol) && symbolsMatch(sig.instrumentId, sig.symbol, String(p.symbol));
  });
}

/**
 * True for an entry that never opened: a LIMIT or STOP order that waits at the broker.
 * A signal that runs is never such an entry.
 */
export function isUntriggeredEntry(sig: any): boolean {
  if (!sig) return false;
  const neverTriggered =
    sig.isEntryTriggered !== true &&
    sig.status !== 'RUNNING' &&
    sig.outcomeStatus !== 'RUNNING';
  const isPendingType = /LIMIT|STOP/.test(String(sig.executionType || '').toUpperCase());
  return neverTriggered && isPendingType;
}

/**
 * True only for a signal that is a pending order at the broker.
 * A signal with a live position is never pending. An order with a signal id belongs only to that
 * signal; the symbol is a fallback only for orders without a signal id.
 * A LIMIT/STOP entry that never triggered counts as pending, so a close cancels it instead of
 * writing a profit or a loss.
 */
export function isPendingOrderAtBroker(user: BrokerSnapshot, sig: any): boolean {
  if (!sig) return false;
  if (hasBrokerPosition(user, sig)) return false;

  const orders = Array.isArray(user?.mt5OpenOrders) ? user!.mt5OpenOrders : [];
  const id = String(sig.id ?? '');
  const matches = (o: any) => {
    if (!o) return false;
    const orderSignalId = String(o.signalId || o.signal_id || '');
    if (orderSignalId) return orderSignalId === id;
    return Boolean(o.symbol) && symbolsMatch(sig.instrumentId, sig.symbol, String(o.symbol));
  };

  if (orders.some(matches)) return true;
  return isUntriggeredEntry(sig);
}
