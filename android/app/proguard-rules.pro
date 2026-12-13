# kotlinx.serialization
-keepattributes *Annotation*, InnerClasses
-keepclassmembers class app.aurora.forecast.data.** { *** Companion; }
-keepclasseswithmembers class app.aurora.forecast.data.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class app.aurora.forecast.data.**$$serializer { *; }
