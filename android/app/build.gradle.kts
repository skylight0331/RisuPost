plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// In-app update (AppUpdater.kt): the GitHub "owner/name" releases come from,
// from ../release-repo.txt (the one place it is set; src-tauri/build.rs and
// scripts/release/ read the same file). Fixed at build time.
val releaseRepo: String = rootProject.file("../release-repo.txt").readText().trim().also {
    require(Regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$").matches(it)) { "release-repo.txt must hold one GitHub owner/name, not '$it'" }
}
// Test builds only: -Prisupost.updateTestManifest=http://127.0.0.1:<port>/android.json
// replaces the GitHub address (reached on the emulator through `adb reverse`).
// Without the property nothing of it is in the APK.
val updateTestManifest: String? = (findProperty("risupost.updateTestManifest") as String?)?.trim()?.ifEmpty { null }?.also {
    require(it.startsWith("http://127.0.0.1:")) { "risupost.updateTestManifest must be http://127.0.0.1:<port>/..., not '$it'" }
}
val updateManifestUrl: String = updateTestManifest ?: "https://github.com/$releaseRepo/releases/latest/download/android.json"
// Test builds only (with the property above): -Prisupost.testVersion=<code>:<name>
// gives that APK a scratch version, so a lower and a higher one can be built.
val testVersion: Pair<Int, String>? = (findProperty("risupost.testVersion") as String?)?.let {
    require(updateTestManifest != null) { "risupost.testVersion is for update test builds only" }
    val (code, name) = it.split(":", limit = 2)
    code.toInt() to name
}

android {
    namespace = "dev.risupost.local"
    compileSdk = 36

    buildFeatures {
        buildConfig = true
    }

    defaultConfig {
        applicationId = "dev.risupost.local"
        // The native server is built with `cargo ndk --platform 24` (stage.py).
        minSdk = 24
        targetSdk = 35
        versionCode = 65
        versionName = "2.1.0"
        testInstrumentationRunner = if (project.findProperty("risupost.testAppLock") == "true")
            "dev.risupost.local.AppLockProbe" else "dev.risupost.local.ReplyAlertsProbe"
        // ABIs are chosen by `splits.abi` below.
        testVersion?.let { (code, name) ->
            versionCode = code
            versionName = name
        }
        buildConfigField("String", "UPDATE_MANIFEST_URL", "\"$updateManifestUrl\"")
        buildConfigField("String", "RELEASES_PAGE", "\"https://github.com/$releaseRepo/releases/latest\"")
        buildConfigField("boolean", "UPDATE_TEST", (updateTestManifest != null).toString())
    }

    // One APK per ABI: each carries only its own librisupost_android.so
    // (staged into src/main/jniLibs/<abi>/ by scripts/stage.py).
    // Outputs: app/build/outputs/apk/<type>/app-<abi>-<type>.apk
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "x86_64")
            isUniversalApk = false
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isDebuggable = false
            // Existing sideloaded installations used this workstation's
            // Android signing identity. Reuse it only for explicit upgrades.
            // prepare-release also verifies the previous APK's certificate.
            if (project.findProperty("risupost.signUpgrade") == "true") {
                require(updateTestManifest == null && testVersion == null) { "Cannot publish a test update" }
                val existing = signingConfigs.getByName("debug")
                require(existing.storeFile?.isFile == true) { "The original Android signing keystore is missing" }
                signingConfig = existing
            }
        }
    }

    packaging {
        jniLibs {
            // Store the native library compressed (a smaller APK to download);
            // it is extracted at install time.
            useLegacyPackaging = true
            // Already stripped by the release profile; leave it byte-for-byte.
            keepDebugSymbols += "**/*.so"
        }
    }

    androidResources {
        // payload.zip must be stored, not compressed again: the server reads it in
        // place as a byte range of the APK (AppFiles.kt, assets.openFd).
        noCompress += listOf("zip")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    // WindowCompat / WindowInsetsCompat: one code path for edge-to-edge,
    // cutouts, the keyboard and the navigation bar on API 24..36.
    implementation("androidx.core:core-ktx:1.13.1")
    // WebViewCompat.addDocumentStartJavaScript: the shell token, on the server origin only.
    implementation("androidx.webkit:webkit:1.12.1")
    // UpdateManifestTest (plain JVM): org.json is only a stub in android.jar there.
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
