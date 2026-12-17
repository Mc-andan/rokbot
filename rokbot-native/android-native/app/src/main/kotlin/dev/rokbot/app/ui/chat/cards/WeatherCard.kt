package dev.rokbot.app.ui.chat.cards

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Air
import androidx.compose.material.icons.rounded.WaterDrop
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.repo.NormalizedChatItem
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import kotlin.math.roundToInt

@Composable
fun WeatherCard(
    item: NormalizedChatItem.RichCard,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val data = item.data
    val location = data.str("location") ?: item.title ?: "Weather"
    val condition = data.str("condition") ?: item.subtitle ?: ""
    val tempObj = data.obj("temperature") ?: data.obj("temp")
    val temp = data.num("temp") ?: data.num("temperature") ?: tempObj?.num("current") ?: tempObj?.num("value") ?: tempObj?.num("temp")
    val unit = data.str("unit") ?: tempObj?.str("unit")?.replace("°", "") ?: "C"
    val high = data.num("high") ?: tempObj?.num("high")
    val low = data.num("low") ?: tempObj?.num("low")
    val feelsLike = data.num("feelsLike")
    val humidity = data.num("humidityPct")
    val wind = data.num("windKph")
    val aqi = data.num("aqi")
    val hourly = data.arr("hourly")
    val daily = data.arr("daily")

    RichCardShell(modifier = modifier) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = location,
                    color = colors.textPrimary,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold
                )
                if (condition.isNotBlank()) {
                    Text(
                        text = condition,
                        color = colors.textSecondary,
                        fontSize = 13.sp
                    )
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(
                    imageVector = Icons.Rounded.WbSunny,
                    contentDescription = null,
                    tint = colors.semanticAmber,
                    modifier = Modifier.size(26.dp)
                )
                Text(
                    text = temp?.let { "${it.roundToInt()}°$unit" } ?: "—",
                    color = colors.textPrimary,
                    fontSize = 28.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (high != null || low != null) {
                Text(
                    text = "H:${high?.roundToInt() ?: "—"}°  L:${low?.roundToInt() ?: "—"}°",
                    color = colors.textSecondary,
                    fontSize = 12.sp
                )
            }
            if (feelsLike != null) {
                Text(
                    text = tr("体感 ${feelsLike.roundToInt()}°$unit", "Feels ${feelsLike.roundToInt()}°$unit"),
                    color = colors.textSecondary,
                    fontSize = 12.sp
                )
            }
            if (humidity != null) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    Icon(Icons.Rounded.WaterDrop, contentDescription = null, tint = colors.blueAccent, modifier = Modifier.size(13.dp))
                    Text("${humidity.roundToInt()}%", color = colors.textSecondary, fontSize = 12.sp)
                }
            }
            if (wind != null) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    Icon(Icons.Rounded.Air, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(13.dp))
                    Text("${wind.roundToInt()} km/h", color = colors.textSecondary, fontSize = 12.sp)
                }
            }
            if (aqi != null) {
                StatusPill(label = "AQI ${aqi.roundToInt()}", color = if (aqi <= 50) colors.success else colors.warning)
            }
        }

        if (hourly.isNotEmpty()) {
            HorizontalDivider(color = colors.borderSubtle)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                hourly.take(12).forEach { pt ->
                    val ptTemp = pt.num("temp") ?: pt.num("tempC")
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = colors.bgSurface2
                    ) {
                        Column(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(pt.str("label").orEmpty(), color = colors.textMuted, fontSize = 11.sp)
                            Text(ptTemp?.let { "${it.roundToInt()}°" } ?: "—", color = colors.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }

        if (daily.isNotEmpty()) {
            HorizontalDivider(color = colors.borderSubtle)
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                daily.take(5).forEach { d ->
                    val dHigh = d.num("high") ?: d.num("temp") ?: d.num("tempC")
                    val dLow = d.num("low")
                    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(d.str("label").orEmpty(), color = colors.textPrimary, fontSize = 12.5.sp, modifier = Modifier.weight(1f))
                        d.str("condition")?.let { c ->
                            Text(c, color = colors.textMuted, fontSize = 12.sp, modifier = Modifier.padding(end = 10.dp))
                        }
                        Text(
                            text = if (dLow != null && dHigh != null) "${dLow.roundToInt()}° / ${dHigh.roundToInt()}°" else "${dHigh?.roundToInt() ?: "—"}°",
                            color = colors.textSecondary,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }
            }
        }
    }
}
