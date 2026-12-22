/**
 * A chart's strategy tester at work: the strategy run as the chart's bars
 * change, older bars asked for where the test reaches past them, and a notice
 * as each new order is taken. Loaded with the tester's kit, so a chart that
 * never opens the tester never fetches it; started in the chart's own scope,
 * so it stops with the chart.
 */
import { createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import { send } from '../engine/client';
import type { BacktestResult, ChartBars, ChartStatus, StrategyRun } from '../engine/protocol';
import { runOf } from './backtest';
import { LiveBacktest, orderNotice } from './backtest-live';
import { defaultBacktest, type BacktestState } from './backtest-state';
import { formulaOf } from './formulas';
import { tfMs } from './timeframes';
import { toast } from './toasts';

export interface TesterChart {
  /** The chart's id with the worker, and its panel's. */
  sid: string;
  id: string;
  tester(): BacktestState | null;
  market(): string;
  timeframe(): string;
  status(): ChartStatus;
}

/** The tester opened or closed: closed, its signals stay on the chart where its trades are drawn. */
export const toggled = (t: BacktestState | null): BacktestState => (t ? { ...t, open: !t.open, kept: t.draw } : defaultBacktest());
/** Taken off the chart: closed, nothing kept, no notices. */
export const OFF = { open: false, kept: false, alerts: false };

export function runTester(c: TesterChart) {
  const [backtest, setBacktest] = createSignal<BacktestResult | null>(null);
  // What the worker backtests: run while the tester is open, its signals are kept on the chart, or its notices are on.
  const runs = (t: BacktestState) => t.open || t.kept || t.alerts;
  const strategyRun = createMemo<StrategyRun | null>(
    () => {
      const t = c.tester();
      return t && runs(t) ? runOf(t, c.market(), t.source === 'script' && t.script ? formulaOf(t.script) : undefined) : null;
    },
    null,
    { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  /** The backtest run as the chart's bars change, while there is a strategy to run. */
  let live: LiveBacktest | null = null;
  createEffect(() => {
    const run = strategyRun();
    if (!run) {
      live?.dispose();
      live = null;
      setBacktest(null);
      return;
    }
    live ??= new LiveBacktest(c.sid, (r) => {
      setBacktest(r);
      noteOrders(r);
    });
    live.set(run);
  });
  onCleanup(() => {
    live?.dispose();
    live = null;
  });
  // A stretch longer than the chart holds: older bars read in behind them.
  let depthAsked = '';
  createEffect(() => {
    const t = c.tester();
    const st = c.status();
    const { days, since } = t?.settings ?? { days: 0, since: 0 };
    if (!t || !runs(t) || (days === 0 && since === 0) || st.loading || st.exhausted) return;
    // The whole history: as much as there is, to a run's most.
    const span = since > 0 ? Date.now() - since : days * 86_400_000;
    const need = days < 0 && since === 0 ? 100_000 : Math.min(100_000, Math.ceil(span / tfMs(c.timeframe())) + 300);
    const key = `${c.market()}|${c.timeframe()}|${need}`;
    if (st.bars >= need || key === depthAsked) return;
    depthAsked = key;
    send({ t: 'depth', id: c.sid, bars: need });
  });
  /** The newest closed bar the last report was of: a notice for an order only as a new one closes. */
  let noticedBar = '';
  function noteOrders(v: BacktestResult | null): void {
    if (!v) return;
    // Followed with notices off too: the first bar to close once they are on says its order.
    const n = orderNotice(v, noticedBar);
    noticedBar = n.seen;
    if (!n.what || !untrack(c.tester)?.alerts) return;
    toast({ tone: 'info', title: n.title, body: n.what });
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      try {
        new Notification(n.title, { body: n.what, tag: `tradoor-bt-${c.id}` });
      } catch {
        // A phone's browser may take notices from a service worker alone: the toast said it.
      }
    }
  }
  return {
    strategyRun,
    backtest,
    data: () => live?.data() ?? null,
    setBars: (bars: ChartBars) => live?.setBars(bars),
  };
}

export type TesterRun = ReturnType<typeof runTester>;
