import React from 'react';
import { Sparkles } from 'lucide-react';
import { CalendarEventCard, type CalendarEventCardData } from './CalendarEventCard';
import { DraftMessageCard, type DraftMessageData } from './DraftMessageCard';
import {
  FinanceHoldingsCard,
  FinanceQuoteCard,
  type FinanceHoldingsData,
  type FinanceQuoteData,
} from './FinanceCards';
import { McpAppCard, type McpAppCardData } from './McpAppCard';
import { ReceiptCommerceCard, type ReceiptCommerceData } from './ReceiptCommerceCards';
import { TravelCard, type TravelCardData } from './TravelCards';
import { WeatherCard, type WeatherCardData } from './WeatherCard';
import { XPostCard, type XPostCardData } from './XPostCard';

export interface RichDomainCardProps {
  cardType: string;
  title?: string;
  subtitle?: string;
  summary?: string;
  data?: Record<string, unknown>;
}

/**
 * Renders structured rich domain cards without ever falling back to raw JSON output.
 */
export const RichDomainCard: React.FC<RichDomainCardProps> = ({
  cardType,
  title,
  subtitle,
  summary,
  data = {},
}) => {
  const kind = cardType.toLowerCase();

  if (kind === 'weather') {
    return <WeatherCard title={title} subtitle={subtitle ?? summary} data={data as WeatherCardData} />;
  }

  if (kind === 'calendar-event' || kind === 'calendar') {
    return <CalendarEventCard title={title} subtitle={subtitle ?? summary} data={data as CalendarEventCardData} />;
  }

  if (kind === 'finance-quote') {
    return <FinanceQuoteCard title={title} subtitle={subtitle ?? summary} data={data as FinanceQuoteData} />;
  }

  if (
    kind === 'finance-holdings' ||
    kind === 'finance-transfers' ||
    kind === 'finance-orders' ||
    kind === 'finance'
  ) {
    return (
      <FinanceHoldingsCard
        cardType={kind}
        title={title}
        subtitle={subtitle ?? summary}
        data={data as FinanceHoldingsData}
      />
    );
  }

  if (kind === 'x-post' || kind === 'x-account' || kind === 'x-chat-thread' || kind === 'x') {
    return <XPostCard cardType={kind} title={title} subtitle={subtitle ?? summary} data={data as XPostCardData} />;
  }

  if (
    kind === 'order-receipt' ||
    kind === 'subscription-receipt' ||
    kind === 'shipment' ||
    kind === 'event-ticket' ||
    kind === 'reservation' ||
    kind === 'receipt'
  ) {
    return (
      <ReceiptCommerceCard
        cardType={kind}
        title={title}
        subtitle={subtitle ?? summary}
        data={data as ReceiptCommerceData}
      />
    );
  }

  if (kind === 'places' || kind === 'flights' || kind === 'hotels' || kind === 'rental-cars') {
    return <TravelCard cardType={kind} title={title} subtitle={subtitle ?? summary} data={data as TravelCardData} />;
  }

  if (kind === 'draft-message') {
    return <DraftMessageCard title={title} subtitle={subtitle ?? summary} data={data as DraftMessageData} />;
  }

  if (kind === 'mcp-app') {
    return <McpAppCard title={title} subtitle={subtitle ?? summary} data={data as McpAppCardData} />;
  }

  // Clean structured fallback (NEVER dumps raw JSON string)
  const readablePairs = Object.entries(data)
    .filter(([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
    .slice(0, 6);

  return (
    <div
      data-testid={`rich-card-${kind || 'generic'}`}
      className="rok-tier-elevated rounded-[18px] p-4 w-full max-w-[380px] text-[var(--rok-text-primary)] space-y-2"
    >
      <div className="flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-[var(--rok-blue-accent)] shrink-0" />
        <div className="text-[13.5px] font-semibold truncate">{title || cardType}</div>
      </div>
      {(subtitle || summary) && (
        <div className="text-[12.5px] text-[var(--rok-text-secondary)]">{subtitle || summary}</div>
      )}
      {readablePairs.length > 0 && (
        <div className="divide-y divide-[var(--rok-hairline-ring)] pt-1">
          {readablePairs.map(([k, v]) => (
            <div key={k} className="py-1 flex items-center justify-between gap-2 text-[12px]">
              <span className="text-[var(--rok-text-muted)] capitalize">{k}</span>
              <span className="font-medium truncate max-w-[200px]">{String(v)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
