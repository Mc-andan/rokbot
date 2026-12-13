package dev.rokbot.app.ui.connectors

import android.content.Context
import dev.rokbot.app.data.model.ConnectorInfo
import dev.rokbot.app.data.remote.HostApiService
import dev.rokbot.app.data.remote.HostEventDecoder
import dev.rokbot.app.ui.detail.detailRequest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

/**
 * Strict connector calls for the Connectors screen. These hit the real host-native routes
 * (`connectors/routes.ts`) and THROW on failure so the UI can show a truthful Toast / Retry banner.
 *
 *   GET   /local/connectors
 *   POST  /local/connectors        { id, catalogId, name, kind?, category?, url?, enabled, account? }
 *   PATCH /local/connectors/:id    { enabled }
 */
private fun encConn(value: String): String =
    URLEncoder.encode(value, StandardCharsets.UTF_8.name()).replace("+", "%20")

internal suspend fun HostApiService.listConnectorsStrict(context: Context): List<ConnectorInfo> {
    val raw = detailRequest(context, "GET", "/local/connectors", null)
    val elem = HostEventDecoder.json.parseToJsonElement(raw)
    val arr = when (elem) {
        is JsonArray -> elem
        is JsonObject -> (elem["connectors"] as? JsonArray)
            ?: (elem["servers"] as? JsonArray)
            ?: (elem["items"] as? JsonArray)
            ?: JsonArray(emptyList())
        else -> JsonArray(emptyList())
    }
    return arr.mapNotNull { runCatching { HostEventDecoder.json.decodeFromJsonElement<ConnectorInfo>(it) }.getOrNull() }
}

/**
 * Reads per-Bot tool permissions if the Host exposes them, returning the lowercase connector/server IDs
 * that have custom overrides for [agentId].
 */
internal suspend fun HostApiService.listBotCustomPermissionConnectorIds(
    context: Context,
    agentId: String
): Set<String> = runCatching {
    val raw = detailRequest(context, "GET", "/local/agents/${encConn(agentId)}/tool-permissions", null)
    val elem = HostEventDecoder.json.parseToJsonElement(raw)
    val ids = LinkedHashSet<String>()
    fun collect(node: Any?) {
        when (node) {
            is JsonArray -> node.forEach { collect(it) }
            is JsonObject -> {
                val cid = (node["connectorId"] as? JsonPrimitive)?.contentOrNull
                    ?: (node["serverId"] as? JsonPrimitive)?.contentOrNull
                if (!cid.isNullOrBlank()) ids.add(cid.lowercase())
                (node["permissions"] ?: node["items"] ?: node["overrides"] ?: node["connectors"])?.let { sub ->
                    if (sub is JsonObject) {
                        sub.keys.forEach { k -> if (k.isNotBlank()) ids.add(k.lowercase()) }
                    } else {
                        collect(sub)
                    }
                }
            }
        }
    }
    collect(elem)
    ids
}.getOrDefault(emptySet())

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
