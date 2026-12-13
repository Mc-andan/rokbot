package dev.rokbot.app.ui.connectors

import android.content.Context
import dev.rokbot.app.data.model.ConnectorInfo
import dev.rokbot.app.data.remote.HostApiService
import dev.rokbot.app.ui.detail.detailRequest
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

/**
 * Strict connector calls for the Connectors screen. These hit the real host-native routes
 * (`connectors/routes.ts`) and THROW on failure so the UI can show a truthful Toast — unlike
 * `HostApiService.toggleConnectorEnabled`, whose `/local/mobile-rpc` fallback always answers ok.
 *
 *   POST  /local/connectors        { id, catalogId, name, kind?, category?, url?, enabled, account? }
 *   PATCH /local/connectors/:id    { enabled }
 */
private fun encConn(value: String): String =
    URLEncoder.encode(value, StandardCharsets.UTF_8.name()).replace("+", "%20")

internal suspend fun HostApiService.setConnectorEnabledStrict(
    context: Context,
    connectorId: String,
    enabled: Boolean
) {
    detailRequest(context, "PATCH", "/local/connectors/${encConn(connectorId)}", buildJsonObject {
        put("enabled", enabled)
    })
}

internal suspend fun HostApiService.installConnectorStrict(
    context: Context,
    connector: ConnectorInfo,
    enabled: Boolean = true,
    accountLabel: String? = null,
    accountEmail: String? = null,
    accountApiKey: String? = null
) {
    detailRequest(context, "POST", "/local/connectors", buildJsonObject {
        put("id", connector.id)
        put("catalogId", connector.id)
        if (connector.name.isNotBlank()) put("name", connector.name)
        when {
            connector.requiresAuth || connector.transport == "oauth" -> put("kind", "oauth")
            connector.transport == "stdio" -> Unit // catalog decides (local MCP presets)
            connector.kind.isNotBlank() -> put("kind", connector.kind)
        }
        if (connector.category.isNotBlank()) put("category", connector.category)
        connector.url?.takeIf { it.isNotBlank() }?.let { put("url", it) }
        put("enabled", enabled)
        if (accountLabel != null || accountEmail != null || accountApiKey != null) {
            putJsonObject("account") {
                accountLabel?.takeIf { it.isNotBlank() }?.let { put("label", it) }
                accountEmail?.takeIf { it.isNotBlank() }?.let { put("email", it) }
                if (!accountApiKey.isNullOrBlank()) put("apiKey", accountApiKey) else put("demo", true)
            }
        }
    })
}
