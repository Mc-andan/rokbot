-keep class dev.rokbot.nativeapp.** { *; }
-keep class dev.grokbot.local.** { *; }
-keep class dev.rokbot.app.data.model.** { *; }
-keepclassmembers class * {
    @kotlinx.serialization.Serializable <fields>;
}
