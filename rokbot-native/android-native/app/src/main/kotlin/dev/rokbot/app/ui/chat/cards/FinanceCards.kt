package dev.rokbot.app.ui.chat.cards

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rokbot.app.data.repo.NormalizedChatItem
import dev.rokbot.app.ui.theme.RokBotPalette
import dev.rokbot.app.ui.theme.tr
import java.util.Locale

@Composable
fun FinanceCards(
    item: NormalizedChatItem.RichCard,
    modifier: Modifier = Modifier
) {
    val colors = RokBotPalette
    val data = item.data
    val symbol = data.str("symbol")
    val price = data.num("price")
    val currency = data.str("currency") ?: "USD"

    if (symbol != null && price != null && item.cardType == "finance-quote") {
        val change = data.num("change")
        val changePct = data.num("changePct")
        val isGain = (change ?: changePct ?: 0.0) >= 0.0
        val deltaColor = if (isGain) colors.success else colors.danger
        val sparkline = data.numList("sparkline")

        RichCardShell(modifier = modifier) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(symbol, color = colors.textPrimary, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        data.str("exchange")?.let { ex ->
                            Text(ex, color = colors.textMuted, fontSize = 11.sp)
                        }
                    }
                    data.str("name")?.let { n ->
                        Text(n, color = colors.textSecondary, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(formatMoney(price, currency), color = colors.textPrimary, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                    if (change != null || changePct != null) {
                        val sign = if (isGain) "+" else ""
                        val label = buildString {
                            if (change != null) append("$sign${String.format(Locale.US, "%.2f", change)} ")
                            if (changePct != null) append("($sign${String.format(Locale.US, "%.2f", changePct)}%)")
                        }.trim()
                        StatusPill(label = label, color = deltaColor)
                    }
                }
            }

            if (sparkline.size >= 2) {
                val minV = sparkline.min()
                val maxV = sparkline.max()
                val span = (maxV - minV).takeIf { it > 0.0 } ?: 1.0
                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(44.dp)
                ) {
                    val path = Path()
                    sparkline.forEachIndexed { idx, v ->
                        val x = if (sparkline.size == 1) 0f else (idx.toFloat() / (sparkline.size - 1)) * size.width
                        val y = size.height - (((v - minV) / span).toFloat() * (size.height - 8f) + 4f)
                        if (idx == 0) path.moveTo(x, y) else path.lineTo(x, y)
                    }
                    drawPath(path = path, color = deltaColor, style = Stroke(width = 2.2.dp.toPx(), cap = StrokeCap.Round))
                    val lastX = size.width
                    val lastY = size.height - (((sparkline.last() - minV) / span).toFloat() * (size.height - 8f) + 4f)
                    drawCircle(color = deltaColor, radius = 3.dp.toPx(), center = Offset(lastX, lastY))
                }
            }

            val metaParts = buildList {
                data.str("marketCap")?.let { add("${tr("市值", "MCap")} $it") }
                data.str("volume")?.let { add("${tr("成交量", "Vol")} $it") }
                data.num("afterHoursPrice")?.let { add("${tr("盘后", "AH")} ${formatMoney(it, currency)}") }
            }
            if (metaParts.isNotEmpty()) {
                Text(metaParts.joinToString(" · "), color = colors.textMuted, fontSize = 11.5.sp)
            }
        }
        return
    }

    // Portfolio: holdings / orders / transfers
    val accountName = data.str("accountName") ?: item.title ?: tr("资产组合", "Portfolio")
    val totalValue = data.num("totalValue")
    val dayChange = data.num("dayChange")
    val dayChangePct = data.num("dayChangePct")
    val holdings = data.arr("holdings")
    val orders = data.arr("orders")
    val transfers = data.arr("transfers")

    RichCardShell(modifier = modifier) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text(accountName, color = colors.textPrimary, fontSize = 15.5.sp, fontWeight = FontWeight.Bold)
                item.subtitle?.let { Text(it, color = colors.textMuted, fontSize = 12.sp) }
            }
            if (totalValue != null) {
                Column(horizontalAlignment = Alignment.End) {
                    Text(formatMoney(totalValue, currency), color = colors.textPrimary, fontSize = 16.5.sp, fontWeight = FontWeight.Bold)
                    if (dayChangePct != null || dayChange != null) {
                        val isGain = (dayChange ?: dayChangePct ?: 0.0) >= 0.0
                        val sign = if (isGain) "+" else ""
                        StatusPill(
                            label = dayChangePct?.let { "$sign${String.format(Locale.US, "%.2f%%", it)}" }
                                ?: "$sign${formatMoney(dayChange, currency)}",
                            color = if (isGain) colors.success else colors.danger
                        )
                    }
                }
            }
        }

        if (holdings.isNotEmpty()) {
            HorizontalDivider(color = colors.borderSubtle)
            Text(tr("持仓", "Holdings"), color = colors.textMuted, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
            holdings.take(6).forEach { h ->
                val sym = h.str("symbol").orEmpty()
                val shares = h.num("shares")
                val valAmt = h.num("value")
                val pct = h.num("changePct")
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(sym, color = colors.textPrimary, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
                        shares?.let { Text("${String.format(Locale.US, "%.2f", it)} sh", color = colors.textMuted, fontSize = 11.5.sp) }
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        valAmt?.let { Text(formatMoney(it, currency), color = colors.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.Medium) }
                        pct?.let {
                            val gain = it >= 0.0
                            Text(
                                "${if (gain) "+" else ""}${String.format(Locale.US, "%.2f%%", it)}",
                                color = if (gain) colors.success else colors.danger,
                                fontSize = 11.5.sp
                            )
                        }
                    }
                }
            }
        }

        if (orders.isNotEmpty()) {
            HorizontalDivider(color = colors.borderSubtle)
            Text(tr("委托订单", "Orders"), color = colors.textMuted, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
            orders.take(6).forEach { o ->
                val side = o.str("side").orEmpty().uppercase(Locale.US)
                val sym = o.str("symbol").orEmpty()
                val qty = o.num("qty")
                val st = o.str("status")
                val oPrice = o.num("price")
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("$side $sym", color = colors.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    qty?.let { Text("${it.toInt()} @ ${formatMoney(oPrice, currency)}", color = colors.textSecondary, fontSize = 12.sp, modifier = Modifier.padding(end = 6.dp)) }
                    st?.let { StatusPill(label = it, color = colors.blueAccent) }
                }
            }
        }

        if (transfers.isNotEmpty()) {
            HorizontalDivider(color = colors.borderSubtle)
            Text(tr("资金划转", "Transfers"), color = colors.textMuted, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
            transfers.take(6).forEach { t ->
                val dir = t.str("direction") ?: "transfer"
                val amt = t.num("amount")
                val cur = t.str("currency") ?: currency
                val cp = t.str("counterparty")
                val st = t.str("status")
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(cp ?: dir, color = colors.textPrimary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        st?.let { Text(it, color = colors.textMuted, fontSize = 11.5.sp) }
                    }
                    Text(formatMoney(amt, cur), color = colors.textPrimary, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}
