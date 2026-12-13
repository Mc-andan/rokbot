package dev.rokbot.app.data.local

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import dev.rokbot.app.data.model.SavedAccountRecord
import dev.rokbot.app.data.remote.HostEventDecoder
import dev.rokbot.nativeapp.ConnectionHistory
import dev.rokbot.nativeapp.Storage
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import java.security.MessageDigest
import java.util.UUID

object HostKeyHelper {
    fun hostId(gatewayUrl: String?, deviceId: String?): String {
        val raw = "${gatewayUrl.orEmpty()}|${deviceId.orEmpty()}"
        if (raw == "|") return "default"
        val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }.take(16)
    }

    fun scopedKey(hostId: String, key: String): String = "$hostId:$key"
}

@Serializable
data class DraftAttachment(
    val localUri: String = "",
    val name: String = "",
    val size: Long = 0L,
    val mimeType: String? = null,
    val committedPath: String? = null,
    val uploadId: String = ""
)

@Serializable
data class PendingUploadItem(
    val uploadId: String = "",
    val localUri: String = "",
    val name: String = "",
    val size: Long = 0L,
    val committedPath: String? = null,
    val mimeType: String? = null
)

@Entity(tableName = "home_snapshots")
data class HomeSnapshotEntity(
    @PrimaryKey val hostId: String,
    val agentsJson: String,
    val hostSettingsJson: String,
    val profileName: String?,
    val profileAvatarUrl: String?,
    val savedAt: Long
)

@Entity(tableName = "cached_transcripts")
data class CachedTranscriptEntity(
    @PrimaryKey val cacheKey: String, // "$hostId:$agentId"
    val hostId: String,
    val agentId: String,
    val entriesJson: String,
    val updatedAt: Long
)

@Entity(tableName = "drafts")
data class DraftEntity(
    @PrimaryKey val draftKey: String, // "$hostId:$agentId"
    val hostId: String,
    val agentId: String,
    val text: String,
    val quoteEntryId: String?,
    val quoteExcerpt: String?,
    val attachmentsJson: String,
    val updatedAt: Long
)

@Entity(tableName = "outbox")
data class OutboxItemEntity(
    @PrimaryKey val id: String,
    val hostId: String,
    val agentId: String,
    val clientNonce: String,
    val prompt: String,
    val attachmentPathsJson: String,
    val attachmentNamesJson: String,
    val pendingUploadsJson: String,
    val attempts: Int,
    val nextAttemptAt: Long,
    val lastError: String?,
    val permanentFailure: Boolean,
    val createdAt: Long
)

@Entity(tableName = "section_collapse")
data class SectionCollapseEntity(
    @PrimaryKey val collapseKey: String, // "$hostId:$sectionKey"
    val hostId: String,
    val sectionKey: String,
    val collapsed: Boolean
)

@Dao
interface HomeSnapshotDao {
    @Query("SELECT * FROM home_snapshots WHERE hostId = :hostId LIMIT 1")
    suspend fun getSnapshot(hostId: String): HomeSnapshotEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSnapshot(entity: HomeSnapshotEntity)

    @Query("DELETE FROM home_snapshots WHERE hostId = :hostId")
    suspend fun deleteForHost(hostId: String)
}

@Dao
interface TranscriptCacheDao {
    @Query("SELECT * FROM cached_transcripts WHERE cacheKey = :cacheKey LIMIT 1")
    suspend fun getTranscript(cacheKey: String): CachedTranscriptEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTranscript(entity: CachedTranscriptEntity)

    @Query("DELETE FROM cached_transcripts WHERE cacheKey = :cacheKey")
    suspend fun deleteTranscript(cacheKey: String)

    @Query(
        """
        DELETE FROM cached_transcripts
        WHERE hostId = :hostId AND cacheKey NOT IN (
            SELECT cacheKey FROM cached_transcripts WHERE hostId = :hostId ORDER BY updatedAt DESC LIMIT 30
        )
        """
    )
    suspend fun pruneLru(hostId: String)
}

@Dao
interface DraftDao {
    @Query("SELECT * FROM drafts WHERE hostId = :hostId")
    fun observeDrafts(hostId: String): Flow<List<DraftEntity>>

    @Query("SELECT * FROM drafts WHERE draftKey = :draftKey LIMIT 1")
    suspend fun getDraft(draftKey: String): DraftEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertDraft(entity: DraftEntity)

    @Query("DELETE FROM drafts WHERE draftKey = :draftKey")
    suspend fun deleteDraft(draftKey: String)
}

@Dao
interface OutboxDao {
    @Query("SELECT * FROM outbox WHERE hostId = :hostId ORDER BY createdAt ASC")
    fun observeOutbox(hostId: String): Flow<List<OutboxItemEntity>>

    @Query("SELECT * FROM outbox WHERE hostId = :hostId ORDER BY createdAt ASC")
    suspend fun getOutbox(hostId: String): List<OutboxItemEntity>

    @Query("SELECT * FROM outbox WHERE hostId = :hostId AND agentId = :agentId ORDER BY createdAt ASC")
    suspend fun getOutboxForAgent(hostId: String, agentId: String): List<OutboxItemEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertItem(item: OutboxItemEntity)

    @Query("DELETE FROM outbox WHERE id = :id")
    suspend fun deleteItem(id: String)

    @Query("DELETE FROM outbox WHERE hostId = :hostId AND agentId = :agentId")
    suspend fun deleteForAgent(hostId: String, agentId: String)
}

@Dao
interface SectionCollapseDao {
    @Query("SELECT * FROM section_collapse WHERE hostId = :hostId")
    fun observeSections(hostId: String): Flow<List<SectionCollapseEntity>>

    @Query("SELECT * FROM section_collapse WHERE hostId = :hostId")
    suspend fun getSections(hostId: String): List<SectionCollapseEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSection(entity: SectionCollapseEntity)

    @Query("DELETE FROM section_collapse WHERE collapseKey = :collapseKey")
    suspend fun deleteSection(collapseKey: String)

    @Query("DELETE FROM section_collapse WHERE hostId = :hostId AND sectionKey = :sectionKey")
    suspend fun deleteSectionByKey(hostId: String, sectionKey: String)
}

@Database(
    entities = [
        HomeSnapshotEntity::class,
        CachedTranscriptEntity::class,
        DraftEntity::class,
        OutboxItemEntity::class,
        SectionCollapseEntity::class
    ],
    version = 1,
    exportSchema = true
)
abstract class LocalCacheDb : RoomDatabase() {
    abstract fun homeSnapshotDao(): HomeSnapshotDao
    abstract fun transcriptCacheDao(): TranscriptCacheDao
    abstract fun draftDao(): DraftDao
    abstract fun outboxDao(): OutboxDao
    abstract fun sectionCollapseDao(): SectionCollapseDao

    suspend fun clearHostCache(hostId: String) {
        homeSnapshotDao().deleteForHost(hostId)
    }

    companion object {
        @Volatile
        private var instance: LocalCacheDb? = null

        fun getInstance(context: Context): LocalCacheDb {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    LocalCacheDb::class.java,
                    "rokbot_native_cache.db"
                ).fallbackToDestructiveMigration(dropAllTables = true)
                    .build()
                    .also { instance = it }
            }
        }
    }
}

/**
 * Persists signed-in accounts (`SavedAccountRecord`) alongside `ConnectionHistory` so existing
 * single-account sessions and Keystore-sealed multi-account credentials coexist cleanly.
 */
object SavedAccountStore {
    private const val PREF_SAVED_ACCOUNTS = "saved_accounts_v1"

    fun load(context: Context): List<SavedAccountRecord> {
        val raw = runCatching { Storage.getStringPref(context, PREF_SAVED_ACCOUNTS, "") }.getOrDefault("")
        val persisted = if (raw.isNullOrBlank()) {
            emptyList()
        } else {
            runCatching { HostEventDecoder.json.decodeFromString<List<SavedAccountRecord>>(raw) }.getOrDefault(emptyList())
        }
        val history = runCatching { ConnectionHistory.load(context) }.getOrDefault(emptyList())
        val merged = LinkedHashMap<String, SavedAccountRecord>()
        persisted.forEach { rec ->
            if (rec.id.isNotBlank()) merged[rec.id] = rec
        }
        // Merge Keystore-backed ConnectionHistory entries (preserves pre-R16 accounts cleanly)
        history.forEach { entry ->
            val active = runCatching { ConnectionHistory.isCurrent(context, entry) }.getOrDefault(false)
            val existing = merged[entry.id]
            val hostUrl = entry.address.orEmpty()
            val username = if (active) {
                Storage.getAccountUsername(context).orEmpty().ifBlank { existing?.username.orEmpty() }
            } else {
                existing?.username.orEmpty()
            }
            val displayName = if (active) {
                Storage.getAccountDisplayName(context).orEmpty().ifBlank { entry.displayName() }
            } else {
                entry.displayName().ifBlank { existing?.displayName.orEmpty() }
            }
            val role = if (active) {
                Storage.getAccountRole(context).orEmpty().ifBlank { existing?.role ?: "member" }
            } else {
                existing?.role?.ifBlank { "member" } ?: "member"
            }
            merged[entry.id] = SavedAccountRecord(
                id = entry.id,
                hostUrl = hostUrl,
                username = username,
                displayName = displayName,
                role = role,
                token = existing?.token.orEmpty(),
                deviceId = entry.deviceId.orEmpty(),
                clientDeviceId = if (active) Storage.getActiveClientDeviceId(context).orEmpty() else existing?.clientDeviceId.orEmpty(),
                isTailcat = entry.type == "tailcat",
                updatedAtMs = existing?.updatedAtMs ?: System.currentTimeMillis()
            )
        }
        // Preserve existing single-account session if not yet in history
        if (Storage.isPaired(context)) {
            val gw = Storage.getGatewayUrl(context).orEmpty()
            val user = Storage.getAccountUsername(context).orEmpty()
            val devId = Storage.getDeviceId(context).orEmpty()
            val alreadyPresent = merged.values.any {
                (devId.isNotBlank() && it.deviceId == devId) ||
                    (it.hostUrl.equals(gw, ignoreCase = true) && it.username.equals(user, ignoreCase = true))
            }
            if (!alreadyPresent && gw.isNotBlank()) {
                val fallbackId = "acct-${HostKeyHelper.hostId(gw, devId.ifBlank { user })}"
                merged[fallbackId] = SavedAccountRecord(
                    id = fallbackId,
                    hostUrl = gw,
                    username = user,
                    displayName = Storage.getAccountDisplayName(context).orEmpty().ifBlank { user.ifBlank { gw } },
                    role = Storage.getAccountRole(context).orEmpty().ifBlank { "member" },
                    token = "",
                    deviceId = devId,
                    clientDeviceId = Storage.getActiveClientDeviceId(context).orEmpty(),
                    isTailcat = Storage.isTailcatEnabled(context),
                    updatedAtMs = System.currentTimeMillis()
                )
            }
        }
        val list = merged.values.sortedByDescending { it.updatedAtMs }
        if (list.isNotEmpty() && raw.isNullOrBlank()) {
            saveRaw(context, list)
        }
        return list
    }

    fun upsertCurrent(
        context: Context,
        hostUrl: String = Storage.getGatewayUrl(context).orEmpty(),
        username: String = Storage.getAccountUsername(context).orEmpty(),
        displayName: String = Storage.getAccountDisplayName(context).orEmpty(),
        role: String = Storage.getAccountRole(context).orEmpty(),
        deviceId: String = Storage.getDeviceId(context).orEmpty(),
        clientDeviceId: String = Storage.getActiveClientDeviceId(context).orEmpty()
    ): List<SavedAccountRecord> {
        val currentHistory = runCatching { ConnectionHistory.load(context) }.getOrDefault(emptyList())
        val activeEntry = currentHistory.firstOrNull { runCatching { ConnectionHistory.isCurrent(context, it) }.getOrDefault(false) }
        val existing = load(context).toMutableList()
        val id = activeEntry?.id
            ?: existing.firstOrNull {
                (deviceId.isNotBlank() && it.deviceId == deviceId) ||
                    (it.hostUrl.equals(hostUrl, ignoreCase = true) && it.username.equals(username, ignoreCase = true))
            }?.id
            ?: UUID.randomUUID().toString()
        val updated = SavedAccountRecord(
            id = id,
            hostUrl = activeEntry?.address ?: hostUrl,
            username = username,
            displayName = displayName.ifBlank { activeEntry?.displayName().orEmpty() }.ifBlank { username.ifBlank { hostUrl } },
            role = role.ifBlank { "member" },
            token = "",
            deviceId = deviceId.ifBlank { activeEntry?.deviceId.orEmpty() },
            clientDeviceId = clientDeviceId,
            isTailcat = activeEntry?.type == "tailcat" || Storage.isTailcatEnabled(context),
            updatedAtMs = System.currentTimeMillis()
        )
        existing.removeAll { it.id == id }
        existing.add(0, updated)
        saveRaw(context, existing)
        return existing
    }

    fun remove(context: Context, accountId: String): List<SavedAccountRecord> {
        val remaining = load(context).filterNot { it.id == accountId }
        saveRaw(context, remaining)
        return remaining
    }

    fun isCurrent(context: Context, record: SavedAccountRecord): Boolean {
        if (!Storage.isPaired(context)) return false
        val history = runCatching { ConnectionHistory.load(context) }.getOrDefault(emptyList())
        val entry = history.firstOrNull { it.id == record.id }
        if (entry != null) {
            return runCatching { ConnectionHistory.isCurrent(context, entry) }.getOrDefault(false)
        }
        val activeDev = Storage.getDeviceId(context).orEmpty()
        val activeGw = Storage.getGatewayUrl(context).orEmpty()
        val activeUser = Storage.getAccountUsername(context).orEmpty()
        return (activeDev.isNotBlank() && activeDev == record.deviceId) ||
            (activeGw.equals(record.hostUrl, ignoreCase = true) && activeUser.equals(record.username, ignoreCase = true))
    }

    private fun saveRaw(context: Context, records: List<SavedAccountRecord>) {
        // Never store plaintext tokens in unencrypted prefs when ConnectionHistory holds the Keystore-sealed token.
        val sanitized = records.take(20).map { it.copy(token = "") }
        runCatching {
            Storage.setStringPref(context, PREF_SAVED_ACCOUNTS, HostEventDecoder.json.encodeToString(sanitized))
        }
    }
}
