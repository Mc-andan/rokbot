import RokBotCore
import SwiftUI

struct RichCardRouter: View {
    let text: String
    let raw: JSONValue
    let palette: RokBotPalette

    var body: some View {
        if let weather = WeatherCardData.extract(from: text, raw: raw) {
            WeatherCardView(data: weather, palette: palette)
        }
    }
}

struct WeatherCardView: View {
    let data: WeatherCardData
    let palette: RokBotPalette

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    if !data.location.isEmpty {
                        Text(data.location)
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(palette.textPrimary)
                    }
                    if !data.condition.isEmpty {
                        Text(data.condition)
                            .font(.system(size: 13))
                            .foregroundStyle(palette.textSecondary)
                    }
                }
                Spacer(minLength: 8)
                Image(systemName: weatherSymbol(for: data.condition))
                    .font(.system(size: 26, weight: .medium))
                    .foregroundStyle(palette.blueAccent)
            }

            HStack(alignment: .firstTextBaseline, spacing: 8) {
                if !data.currentTemp.isEmpty {
                    Text("\(data.currentTemp)\(data.unit)")
                        .font(.system(size: 32, weight: .bold, design: .rounded))
                        .foregroundStyle(palette.textPrimary)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    if let high = data.highTemp, let low = data.lowTemp {
                        Text("H \(high)\(data.unit) · L \(low)\(data.unit)")
                            .font(.system(size: 12.5, weight: .medium))
                            .foregroundStyle(palette.textSecondary)
                    }
                    if data.humidity != nil || data.wind != nil {
                        let meta = [data.humidity.map { L10n.t("湿度 \($0)", "Humidity \($0)") }, data.wind]
                            .compactMap { $0 }
                            .joined(separator: " · ")
                        Text(meta)
                            .font(.system(size: 11.5))
                            .foregroundStyle(palette.textMuted)
                    }
                }
            }

            if !data.forecast.isEmpty {
                RokBotDivider()
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(data.forecast) { day in
                            VStack(spacing: 4) {
                                Text(day.day)
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(palette.textSecondary)
                                Image(systemName: weatherSymbol(for: day.condition))
                                    .font(.system(size: 14))
                                    .foregroundStyle(palette.blueAccent)
                                if let h = day.high, let l = day.low {
                                    Text("\(h)/\(l)")
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundStyle(palette.textPrimary)
                                }
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 7)
                            .background(palette.bgSurface2)
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }
                    }
                }
            }
        }
        .padding(14)
        .frame(maxWidth: 320, alignment: .leading)
        .background(palette.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .stroke(palette.border, lineWidth: 0.75)
        )
        .shadow(color: palette.shadowAmbient, radius: 6, y: 2)
    }

    private func weatherSymbol(for cond: String) -> String {
        let lower = cond.lowercased()
        if lower.contains("rain") || lower.contains("雨") { return "cloud.rain.fill" }
        if lower.contains("snow") || lower.contains("雪") { return "cloud.snow.fill" }
        if lower.contains("thunder") || lower.contains("雷") { return "cloud.bolt.rain.fill" }
        if lower.contains("cloud") || lower.contains("阴") || lower.contains("多云") { return "cloud.sun.fill" }
        if lower.contains("fog") || lower.contains("雾") { return "cloud.fog.fill" }
        return "sun.max.fill"
    }
}
