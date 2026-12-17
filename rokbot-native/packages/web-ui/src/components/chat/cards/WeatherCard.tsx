import React from 'react';
import { Cloud, CloudRain, Droplets, Sun, Wind } from 'lucide-react';

export interface WeatherTemperatureObject {
  current?: number | string;
  value?: number | string;
  temp?: number | string;
  high?: number | string;
  low?: number | string;
  unit?: string;
}

export interface WeatherCardData {
  location?: string;
  city?: string;
  temperature?: number | string | WeatherTemperatureObject;
  temp?: number | string | WeatherTemperatureObject;
  unit?: string;
  condition?: string | Record<string, unknown>;
  summary?: string | Record<string, unknown>;
  high?: number | string | Record<string, unknown>;
  low?: number | string | Record<string, unknown>;
  humidity?: string | number | Record<string, unknown>;
  wind?: string | Record<string, unknown>;
  forecast?: Array<{ label?: string; day?: string; temp?: string | number | WeatherTemperatureObject; condition?: string }>;
}

function toScalarText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const candidate = obj.current ?? obj.value ?? obj.temp ?? obj.label ?? obj.text ?? obj.name;
    if (candidate !== undefined && candidate !== value) {
      return toScalarText(candidate);
    }
  }
  return '';
}

export const WeatherCard: React.FC<{
  title?: string;
  subtitle?: string;
  data: WeatherCardData;
}> = ({ title, subtitle, data }) => {
  const loc = toScalarText(data.location) || toScalarText(data.city) || title || 'Weather';
  const tempSource = data.temperature ?? data.temp;
  const tempRecord =
    tempSource && typeof tempSource === 'object' ? (tempSource as Record<string, unknown>) : null;
  const temp = toScalarText(tempSource) || '--';
  const unit = toScalarText(data.unit ?? tempRecord?.unit) || '°C';
  const highRaw = data.high ?? tempRecord?.high;
  const lowRaw = data.low ?? tempRecord?.low;
  const highText = highRaw !== undefined ? toScalarText(highRaw) : '';
  const lowText = lowRaw !== undefined ? toScalarText(lowRaw) : '';
  const humidityText = data.humidity !== undefined ? toScalarText(data.humidity) : '';
  const windText = toScalarText(data.wind);
  const cond = toScalarText(data.condition) || toScalarText(data.summary) || subtitle || '';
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
        {(highText || lowText) && (
          <div className="text-[12px] text-[var(--rok-text-secondary)] font-mono tabular-nums">
            H:{highText || '--'}° · L:{lowText || '--'}°
          </div>
        )}
      </div>

      {(humidityText || windText) && (
        <div className="flex items-center gap-3 text-[11.5px] text-[var(--rok-text-secondary)] pt-2 border-t border-[var(--rok-hairline-ring)]">
          {humidityText && (
            <span className="inline-flex items-center gap-1">
              <Droplets className="w-3.5 h-3.5 text-sky-500" />
              {humidityText}
            </span>
          )}
          {windText && (
            <span className="inline-flex items-center gap-1">
              <Wind className="w-3.5 h-3.5 text-sky-500" />
              {windText}
            </span>
          )}
        </div>
      )}

      {Array.isArray(data.forecast) && data.forecast.length > 0 && (
        <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-[var(--rok-hairline-ring)]">
          {data.forecast.slice(0, 4).map((f, idx) => (
            <div key={idx} className="rounded-[10px] bg-[var(--rok-bg-surface-2)]/70 p-1.5 text-center text-[11px]">
              <div className="text-[var(--rok-text-muted)] truncate">{toScalarText(f.label) || toScalarText(f.day)}</div>
              <div className="font-semibold mt-0.5 tabular-nums">{toScalarText(f.temp) || '--'}°</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
