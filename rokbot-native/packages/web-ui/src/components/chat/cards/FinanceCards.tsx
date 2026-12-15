import React from 'react';
import { ArrowDownRight, ArrowUpRight, Briefcase, TrendingUp } from 'lucide-react';

export interface FinanceQuoteData {
  symbol?: string;
  name?: string;
  price?: number | string;
  currency?: string;
  change?: number | string;
  changePercent?: number | string;
  marketCap?: string;
  volume?: string;
  exchange?: string;
}

export interface FinanceHoldingsData {
  accountName?: string;
  totalValue?: number | string;
  currency?: string;
  dayChange?: number | string;
  dayChangePercent?: number | string;
  holdings?: Array<{
    symbol: string;
    name?: string;
    shares?: number | string;
    value?: number | string;
    changePercent?: number | string;
  }>;
  items?: Array<{
    id?: string;
    label?: string;
    amount?: number | string;
    status?: string;
    date?: string;
  }>;
}

export const FinanceQuoteCard: React.FC<{
  title?: string;
  subtitle?: string;
  data: FinanceQuoteData;
}> = ({ title, subtitle, data }) => {
  const symbol = data.symbol || title || 'QUOTE';
  const name = data.name || subtitle || '';
  const changeNum = Number(String(data.change ?? data.changePercent ?? '0').replace(/[^0-9.-]/g, ''));
  const isUp = !Number.isNaN(changeNum) && changeNum >= 0;

  return (
    <div
      data-testid="rich-card-finance-quote"
      className="rok-tier-elevated rounded-[18px] p-4 w-full max-w-[360px] text-[var(--rok-text-primary)] space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[15px] font-bold tracking-tight">{symbol}</span>
            {data.exchange && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)] font-mono">
                {data.exchange}
              </span>
            )}
          </div>
          {name && <div className="text-[12px] text-[var(--rok-text-secondary)] truncate">{name}</div>}
        </div>
        <span
          className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11.5px] font-semibold tabular-nums ${
            isUp
              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
          }`}
        >
          {isUp ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
          {data.changePercent !== undefined ? `${data.changePercent}` : `${data.change ?? '0'}`}
        </span>
      </div>

      <div className="text-[26px] font-bold tabular-nums tracking-tight">
        {data.currency || '$'}
        {data.price ?? '--'}
      </div>

      {(data.marketCap || data.volume) && (
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--rok-hairline-ring)] text-[11.5px] text-[var(--rok-text-secondary)]">
          {data.marketCap && (
            <div>
              <span className="text-[var(--rok-text-muted)]">MCap: </span>
              <span className="font-mono font-medium">{data.marketCap}</span>
            </div>
          )}
          {data.volume && (
            <div>
              <span className="text-[var(--rok-text-muted)]">Vol: </span>
              <span className="font-mono font-medium">{data.volume}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const FinanceHoldingsCard: React.FC<{
  cardType: string;
  title?: string;
  subtitle?: string;
  data: FinanceHoldingsData;
}> = ({ cardType, title, subtitle, data }) => {
  const holdings = Array.isArray(data.holdings) ? data.holdings : [];
  const items = Array.isArray(data.items) ? data.items : [];

  return (
    <div
      data-testid={`rich-card-${cardType}`}
      className="rok-tier-elevated rounded-[18px] p-4 w-full max-w-[400px] text-[var(--rok-text-primary)] space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-[10px] bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
            {holdings.length > 0 ? <Briefcase className="w-4 h-4" /> : <TrendingUp className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold truncate">
              {data.accountName || title || 'Portfolio'}
            </div>
            {subtitle && <div className="text-[11.5px] text-[var(--rok-text-muted)] truncate">{subtitle}</div>}
          </div>
        </div>
        {data.totalValue !== undefined && (
          <div className="text-right shrink-0">
            <div className="text-[15px] font-bold tabular-nums">
              {data.currency || '$'}
              {data.totalValue}
            </div>
            {data.dayChangePercent !== undefined && (
              <div className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                {data.dayChangePercent}
              </div>
            )}
          </div>
        )}
      </div>

      {holdings.length > 0 && (
        <div className="divide-y divide-[var(--rok-hairline-ring)] border-t border-[var(--rok-hairline-ring)] pt-1">
          {holdings.slice(0, 6).map((h, i) => (
            <div key={i} className="py-1.5 flex items-center justify-between gap-2 text-[12.5px]">
              <div className="min-w-0">
                <span className="font-semibold">{h.symbol}</span>
                {h.shares !== undefined && (
                  <span className="text-[11px] text-[var(--rok-text-muted)] ml-1.5">× {h.shares}</span>
                )}
              </div>
              <div className="text-right tabular-nums shrink-0">
                <span className="font-medium">{h.value ?? '--'}</span>
                {h.changePercent !== undefined && (
                  <span className="ml-1.5 text-[11px] text-[var(--rok-text-muted)]">{h.changePercent}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="divide-y divide-[var(--rok-hairline-ring)] border-t border-[var(--rok-hairline-ring)] pt-1">
          {items.slice(0, 6).map((it, i) => (
            <div key={it.id ?? i} className="py-1.5 flex items-center justify-between gap-2 text-[12.5px]">
              <div className="min-w-0 truncate">{it.label || it.status || 'Entry'}</div>
              <div className="font-mono font-medium shrink-0">{it.amount ?? it.date ?? ''}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
