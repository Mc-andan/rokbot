package dev.rokbot.app.data.remote

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import dev.rokbot.app.BuildConfig
import dev.rokbot.app.data.model.BoxDiskPressure
import dev.rokbot.app.data.model.NotificationItem
import dev.rokbot.nativeapp.Storage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.BufferedReader
import java.io.InputStreamReader
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit
import kotlin.math.min
import kotlin.random.Random

enum class StreamConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    PAUSED_BACKGROUND
}

class HostEventStream(
    private val context: Context,
    private val baseClient: OkHttpClient,
    private val resolveGatewayUrl: suspend () -> String?
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val sseClient: OkHttpClient = baseClient.newBuilder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .connectTimeout(15, TimeUnit.SECONDS)
        .build()

    private val _connectionState = MutableStateFlow(StreamConnectionState.DISCONNECTED)
    val connectionState: StateFlow<StreamConnectionState> = _connectionState.asStateFlow()

    private val _events = MutableSharedFlow<HostEvent>(extraBufferCapacity = 256)
    val events: SharedFlow<HostEvent> = _events.asSharedFlow()

    private val _notifications = MutableSharedFlow<NotificationItem>(extraBufferCapacity = 64)
    val notifications: SharedFlow<NotificationItem> = _notifications.asSharedFlow()

    private val _diskPressure = MutableStateFlow<BoxDiskPressure?>(null)
    val diskPressure: StateFlow<BoxDiskPressure?> = _diskPressure.asStateFlow()

    private val _reconnectTrigger = MutableSharedFlow<Unit>(extraBufferCapacity = 16)

    @Volatile
    private var isForeground = false
    private val foregroundFlow = MutableStateFlow(false)
    @Volatile
    private var started = false
    @Volatile
    private var lastEventId: String? = null
    @Volatile
    private var lastNotificationId: String? =
        runCatching { Storage.getStringPref(context, PREF_LAST_NOTIF_ID, "") }.getOrNull()?.takeIf { it.isNotBlank() }
    private val seenNotificationIdsLock = Any()
    private val seenNotificationIds = LinkedHashSet<String>()
    @Volatile
    private var activeEventsCall: Call? = null
    @Volatile
    private var activeNotifCall: Call? = null
    @Volatile
    private var lastActivityMs: Long = 0L

    private var mainJob: Job? = null
    private var notifJob: Job? = null
    private var networkRegistered = false

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            triggerReconnect()
        }
    }

    fun start() {
        if (started) return
        started = true
        registerNetworkCallback()
        mainJob = scope.launch { runEventsLoop() }
        notifJob = scope.launch { runNotificationsLoop() }
    }

    fun stop() {
        started = false
        foregroundFlow.value = true
        unregisterNetworkCallback()
        mainJob?.cancel()
        notifJob?.cancel()
        activeEventsCall?.cancel()
        activeNotifCall?.cancel()
        _connectionState.value = StreamConnectionState.DISCONNECTED
    }

    fun setForeground(foreground: Boolean) {
        val changed = isForeground != foreground
        isForeground = foreground
        foregroundFlow.value = foreground
        if (changed) {
            if (foreground) {
                triggerReconnect()
            } else {
                activeEventsCall?.cancel()
                if (_connectionState.value != StreamConnectionState.DISCONNECTED) {
                    _connectionState.value = StreamConnectionState.PAUSED_BACKGROUND
                }
            }
            // Refresh /notifications/events header x-rokbot-foreground
            activeNotifCall?.cancel()
        }
    }

    fun triggerReconnect() {
        activeEventsCall?.cancel()
        _reconnectTrigger.tryEmit(Unit)
    }

    fun resetSession() {
        lastEventId = null
        lastNotificationId = null
        runCatching { Storage.setStringPref(context, PREF_LAST_NOTIF_ID, "") }
        synchronized(seenNotificationIdsLock) { seenNotificationIds.clear() }
        _diskPressure.value = null
        triggerReconnect()
        activeNotifCall?.cancel()
    }

    private suspend fun runEventsLoop() {
        var baseRetryMs = 1000L
        var attempt = 0
        while (scope.isActive && started) {
            if (!Storage.isPaired(context)) {
                _connectionState.value = StreamConnectionState.DISCONNECTED
                delay(1500)
                continue
            }
            if (!isForeground) {
                _connectionState.value = StreamConnectionState.PAUSED_BACKGROUND
                foregroundFlow.first { it || !started }
                continue
            }

            val token = Storage.getToken(context)
            val gateway = resolveGatewayUrl()?.trimEnd('/')
            if (token.isNullOrBlank() || gateway.isNullOrBlank()) {
                _connectionState.value = StreamConnectionState.RECONNECTING
                delay(2000)
                continue
            }

            _connectionState.value = if (attempt == 0) StreamConnectionState.CONNECTING else StreamConnectionState.RECONNECTING
            val connectedAtMs = System.currentTimeMillis()
            var streamFailed = false

            val url = "$gateway/events"
            val reqBuilder = Request.Builder()
                .url(url)
                .header("Authorization", "Bearer $token")
                .header("Accept", "text/event-stream")
                .header("x-sand-slim-avatars", "1")
                .header("x-rokbot-client", "rokbot-android-native/${BuildConfig.VERSION_NAME}")
            lastEventId?.let { reqBuilder.header("Last-Event-ID", it) }

            val call = sseClient.newCall(reqBuilder.build())
            activeEventsCall = call
            var watchdogJob: Job? = null
            try {
                val resp = call.execute()
                resp.use { r ->
                    if (!r.isSuccessful) {
                        streamFailed = true
                    } else {
                        val body = r.body
                        if (body == null) {
                            streamFailed = true
                        } else {
                            _connectionState.value = StreamConnectionState.CONNECTED
                            lastActivityMs = System.currentTimeMillis()
                            watchdogJob = scope.launch {
                                while (isActive) {
                                    delay(5000)
                                    val silence = System.currentTimeMillis() - lastActivityMs
                                    if (silence >= 45_000L) {
                                        call.cancel()
                                        break
                                    }
                                }
                            }
                            val reader = BufferedReader(InputStreamReader(body.byteStream(), StandardCharsets.UTF_8))
                            val parser = SseLineParser()
                            while (scope.isActive && isForeground && started) {
                                val line = reader.readLine() ?: break
                                lastActivityMs = System.currentTimeMillis()
                                when (val out = parser.feedLine(line)) {
                                    is SseParserOutput.Retry -> baseRetryMs = out.retryMs.coerceIn(500L, 10_000L)
                                    is SseParserOutput.Comment -> Unit
                                    is SseParserOutput.Frame -> {
                                        out.frame.id?.let { lastEventId = it }
                                        val event = HostEventDecoder.decodeEventFrame(out.frame)
                                        if (event != null) {
                                            if (event is HostEvent.DiskPressureChanged) {
                                                _diskPressure.value = event.pressure
                                            }
                                            _events.emit(event)
                                        }
                                    }
                                    null -> Unit
                                }
                            }
                        }
                    }
                }
            } catch (_: Throwable) {
                streamFailed = true
            } finally {
                watchdogJob?.cancel()
                if (activeEventsCall === call) activeEventsCall = null
            }

            if (!started || !isForeground) continue

            val healthyDuration = System.currentTimeMillis() - connectedAtMs
            if (healthyDuration >= 60_000L && !streamFailed) {
                attempt = 0
            } else {
                attempt++
            }

            // Exponential backoff with full jitter, capped at 30 s
            val maxDelay = min(30_000L, baseRetryMs * (1L shl min(attempt - 1, 5)))
            val jitterDelay = if (maxDelay <= 0L) 1000L else Random.nextLong(maxDelay / 2, maxDelay + 1)
            _connectionState.value = StreamConnectionState.RECONNECTING
            delay(jitterDelay)
        }
    }

    private suspend fun runNotificationsLoop() {
        var attempt = 0
        while (scope.isActive && started) {
            if (!Storage.isPaired(context)) {
                delay(2500)
                continue
            }
            val token = Storage.getToken(context)
            val gateway = resolveGatewayUrl()?.trimEnd('/')
            if (token.isNullOrBlank() || gateway.isNullOrBlank()) {
                delay(3000)
                continue
            }
            val reqBuilder = Request.Builder()
                .url("$gateway/notifications/events")
                .header("Authorization", "Bearer $token")
                .header("Accept", "text/event-stream")
            if (isForeground) {
                reqBuilder.header("x-rokbot-foreground", "1")
            }
            lastNotificationId?.let { reqBuilder.header("Last-Event-ID", it) }

            val call = sseClient.newCall(reqBuilder.build())
            activeNotifCall = call
            val connectedAtMs = System.currentTimeMillis()
            var notifWatchdog: Job? = null
            try {
                val resp = call.execute()
                resp.use { r ->
                    val body = r.body
                    if (r.isSuccessful && body != null) {
                        var lastNotifPing = System.currentTimeMillis()
                        notifWatchdog = scope.launch {
                            while (isActive) {
                                delay(10_000)
                                if (System.currentTimeMillis() - lastNotifPing >= 45_000L) {
                                    call.cancel()
                                    break
                                }
                            }
                        }
                        val reader = BufferedReader(InputStreamReader(body.byteStream(), StandardCharsets.UTF_8))
                        val parser = SseLineParser()
                        while (scope.isActive && started) {
                            val line = reader.readLine() ?: break
                            lastNotifPing = System.currentTimeMillis()
                            when (val out = parser.feedLine(line)) {
                                is SseParserOutput.Frame -> {
                                    out.frame.id?.takeIf { it.isNotBlank() }?.let { id ->
                                        lastNotificationId = id
                                        runCatching { Storage.setStringPref(context, PREF_LAST_NOTIF_ID, id) }
                                    }
                                    HostEventDecoder.decodeNotificationFrame(out.frame)?.let { item ->
                                        val isDup = item.id.isNotBlank() && synchronized(seenNotificationIdsLock) {
                                            if (item.id in seenNotificationIds) {
                                                true
                                            } else {
                                                seenNotificationIds.add(item.id)
                                                if (seenNotificationIds.size > 200) {
                                                    val it = seenNotificationIds.iterator()
                                                    if (it.hasNext()) {
                                                        it.next()
                                                        it.remove()
                                                    }
                                                }
                                                false
                                            }
                                        }
                                        if (!isDup) {
                                            _notifications.emit(item)
                                        }
                                    }
                                }
                                else -> Unit
                            }
                        }
                    }
                }
            } catch (_: Throwable) {
                // Reconnect with backoff
            } finally {
                notifWatchdog?.cancel()
                if (activeNotifCall === call) activeNotifCall = null
            }

            if (!started) break
            if (System.currentTimeMillis() - connectedAtMs >= 60_000L) {
                attempt = 0
            } else {
                attempt++
            }
            val backoff = min(30_000L, 1000L * (1L shl min(attempt, 5)))
            delay(Random.nextLong(backoff / 2, backoff + 1))
        }
    }

    private fun registerNetworkCallback() {
        if (networkRegistered) return
        runCatching {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            cm.registerNetworkCallback(req, networkCallback)
            networkRegistered = true
        }
    }

    private fun unregisterNetworkCallback() {
        if (!networkRegistered) return
        runCatching {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            cm.unregisterNetworkCallback(networkCallback)
            networkRegistered = false
        }
    }

    companion object {
        private const val PREF_LAST_NOTIF_ID = "sse_last_notification_id"
    }
}
