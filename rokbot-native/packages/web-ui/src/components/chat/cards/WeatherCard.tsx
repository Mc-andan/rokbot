import React from 'react';
import { Cloud, CloudRain, Droplets, Sun, Wind } from 'lucide-react';

export interface WeatherCardData {
  location?: string;
  city?: string;
  temperature?: number | string;
  temp?: number | string;
  unit?: string;
  condition?: string;
  summary?: string;
  high?: number | string;
  low?: number | string;
  humidity?: string | number;
  wind?: string;
  forecast?: Array<{ label?: string; day?: string; temp?: string | number; condition?: string }>;
}

export const WeatherCard: React.FC<{
  title?: string;
  subtitle?: string;
  data: WeatherCardData;
}> = ({ title, subtitle, data }) => {
  const loc = data.location || data.city || title || 'Weather';
  const temp = data.temperature ?? data.temp ?? '--';
  const unit = data.unit || '°C';
  const cond = data.condition || data.summary || subtitle || '';
  const isRain = /rain|shower|storm|雨/i.test(cond);
  const isCloud = /cloud|overcast|fog|阴|多云/i.test(cond);

  return (
    <div
      data-testid="rich-card-weather"
      className="rok-tier-elevated rounded-[18px] p-4 w-full max-w-[360px] bg-gradient-to-br from-sky-500/12 via-[var(--rok-surface-elevated)] to-indigo-500/10 text-[var(--rok-text-primary)] space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold truncate">{loc}</div>
          {cond && <div className="text-[12.5px] text-[var(--rok-text-secondary)] mt-0.5">{cond}</div>}
        </div>
        <div className="w-10 h-10 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
          {isRain ? <CloudRain className="w-5 h-5" /> : isCloud ? <Cloud className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
        </div>
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <div className="text-[32px] font-bold tracking-tight tabular-nums">
          {temp}
          <span className="text-[16px] font-medium ml-0.5 text-[var(--rok-text-secondary)]">{unit}</span>
        </div>
        {(data.high !== undefined || data.low !== undefined) && (
          <div className="text-[12px] text-[var(--rok-text-secondary)] font-mono tabular-nums">
            H:{data.high ?? '--'}° · L:{data.low ?? '--'}°
          </div>
        )}
      </div>

      {(data.humidity !== undefined || data.wind) && (
        <div className="flex items-center gap-3 text-[11.5px] text-[var(--rok-text-secondary)] pt-2 border-t border-[var(--rok-hairline-ring)]">
          {data.humidity !== undefined && (
            <span className="inline-flex items-center gap-1">
              <Droplets className="w-3.5 h-3.5 text-sky-500" />
              {data.humidity}
            </span>
          )}
          {data.wind && (
            <span className="inline-flex items-center gap-1">
              <Wind className="w-3.5 h-3.5 text-sky-500" />
              {data.wind}
            </span>
          )}
        </div>
      )}

      {Array.isArray(data.forecast) && data.forecast.length > 0 && (
        <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-[var(--rok-hairline-ring)]">
          {data.forecast.slice(0, 4).map((f, idx) => (
            <div key={idx} className="rounded-[10px] bg-[var(--rok-bg-surface-2)]/70 p-1.5 text-center text-[11px]">
              <div className="text-[var(--rok-text-muted)] truncate">{f.label || f.day || ''}</div>
              <div className="font-semibold mt-0.5 tabular-nums">{f.temp ?? '--'}°</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
