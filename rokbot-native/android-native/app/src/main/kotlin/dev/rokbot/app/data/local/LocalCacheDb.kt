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
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.Serializable
import java.security.MessageDigest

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
