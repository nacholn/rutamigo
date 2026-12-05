# App-specific R8 rules (release builds, minifyEnabled true).
#
# Capacitor (com.getcapacitor plugins, @PluginMethod, Cordova), Credential
# Manager and the Capacitor plugins ship consumer rules, so nothing
# needs to be kept by hand here. If a plugin works in debug but fails in release
# ("method not found", plugin not registered), add a -keep rule for its classes.
# See docs/deployment/FEATURE_NATIVE_APPS.md.

# Readable stack traces in Play Console / Android Vitals (with the mapping.txt
# that the AAB embeds).
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
