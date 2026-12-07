# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# rustls-platform-verifier reaches this component only through JNI, so R8
# cannot see the usage and would strip it from release builds.
-keep, includedescriptorclasses class org.rustls.platformverifier.** { *; }

# Rust calls these Activity methods by name; the service exposes a JNI callback.
-keepclassmembers class com.sukirya.phi.MainActivity {
    public void backgroundAgentApp();
    public void prepareAgentWork(java.lang.String, java.lang.String, java.lang.String);
    public void releaseAgentWork();
    public void setAgentRun(java.lang.String, boolean);
}
-keep class com.sukirya.phi.AgentRunService { *; }
