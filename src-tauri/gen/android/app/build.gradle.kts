import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// Release signing: create src-tauri/gen/android/keystore.properties
// (gitignored) with keyAlias, keyPassword, storeFile, storePassword and an
// optional storeType. GitHub Actions supplies the same settings via its
// environment. Release builds always require the same release keystore.
val isGitHubActions = providers.environmentVariable("GITHUB_ACTIONS").orNull == "true"
val keystoreProperties = Properties().apply {
    if (isGitHubActions) {
        mapOf(
            "storeFile" to "ANDROID_KEYSTORE_FILE",
            "storePassword" to "ANDROID_STORE_PASSWORD",
            "keyAlias" to "ANDROID_KEY_ALIAS",
            "keyPassword" to "ANDROID_KEY_PASSWORD",
            "storeType" to "ANDROID_STORE_TYPE",
        ).forEach { (property, variable) ->
            providers.environmentVariable(variable).orNull?.takeIf { it.isNotEmpty() }?.let {
                setProperty(property, it)
            }
        }
    } else {
        val propFile = rootProject.file("keystore.properties")
        if (propFile.exists()) {
            propFile.inputStream().use { load(it) }
        }
    }
}
val hasReleaseKeystore = listOf(
    "keyAlias",
    "keyPassword",
    "storeFile",
    "storePassword",
).all { !keystoreProperties.getProperty(it).isNullOrEmpty() }
check(!isGitHubActions || hasReleaseKeystore) {
    "GitHub Actions requires a complete Android release signing configuration."
}
gradle.taskGraph.whenReady {
    check(hasReleaseKeystore || allTasks.none {
        it.project == project && it.name.contains("release", ignoreCase = true)
    }) {
        "Release builds require keystore.properties or CI signing credentials. Use the original signing key to preserve installed app data."
    }
}

// APKs built from the same app version must still advance for vendor installers.
// CI sets one value for both APK and AAB; local builds use the same time epoch.
val releaseVersionCode = providers.environmentVariable("ANDROID_VERSION_CODE").orNull
    ?.toInt() ?: (System.currentTimeMillis() / 60_000L).toInt()
check(releaseVersionCode in 1..2_100_000_000) { "Invalid ANDROID_VERSION_CODE" }

android {
    compileSdk = 36
    ndkVersion = "27.2.12479018"
    namespace = "com.sukirya.phi"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "com.sukirya.phi"
        minSdk = 24
        targetSdk = 36
        versionCode = releaseVersionCode
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keystoreProperties.getProperty("storeType")?.let { storeType = it }
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            optimization {
               enable = true
            }
            // R8: shrink and obfuscate bytecode, drop unused resources.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
            signingConfig = if (hasReleaseKeystore) {
                signingConfigs.getByName("release")
            } else {
                null
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures {
        buildConfig = true
    }
    // PRoot and its freestanding ELF loader must be extracted into the
    // installer's executable nativeLibraryDir, never the writable data dir.
    packaging {
        jniLibs.useLegacyPackaging = true
    }
    sourceSets.getByName("main") {
        // AGP 9 rejects Providers here; preBuild wires the generator dependency below.
        jniLibs.srcDir(layout.buildDirectory.dir("linux-runtime/jniLibs").get().asFile)
        assets.srcDir(layout.buildDirectory.dir("linux-runtime/assets").get().asFile)
    }
}

val runtimeSource = rootProject.file("../../android-runtime")
val runtimeOutput = layout.buildDirectory.dir("linux-runtime")
val androidSdkDirectory = androidComponents.sdkComponents.sdkDirectory
val prepareLinuxRuntime = tasks.register<Exec>("prepareLinuxRuntime") {
    inputs.files(fileTree(runtimeSource) {
        include("build.py", "CMakeLists.txt", "replace.h")
    })
    outputs.dir(runtimeOutput)
    val python = if (System.getProperty("os.name").startsWith("Windows")) "python" else "python3"
    commandLine(
        python, runtimeSource.resolve("build.py").absolutePath,
        "--sdk", androidSdkDirectory.get().asFile.absolutePath,
        "--output", runtimeOutput.get().dir("jniLibs").asFile.absolutePath,
        "--assets", runtimeOutput.get().dir("assets").asFile.absolutePath,
    )
}
tasks.named("preBuild") { dependsOn(prepareLinuxRuntime) }

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_11
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    // Required by rustls-platform-verifier's Android certificate verification;
    // the version is pinned to Cargo.lock by the root build script.
    implementation("org.rustls:rustls-platform-verifier")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
