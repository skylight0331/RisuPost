plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "dev.risupost.local"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.risupost.local"
        // The native server is built with `cargo ndk --platform 24` (stage.py).
        minSdk = 24
        targetSdk = 35
        versionCode = 8
        versionName = "0.6.1"
        // ABIs are chosen by `splits.abi` below.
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
}
