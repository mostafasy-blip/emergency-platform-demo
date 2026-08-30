// DISPOSABLE demo app module. Deliberately dependency-light:
// - no AppCompat / Material components (plain android.app.Activity)
// - no OkHttp/Retrofit (java.net.HttpURLConnection instead)
// - no Gson/Moshi (a ~150-line hand-rolled JSON parser instead)
// This keeps `gradlew assembleDebug` as fast and low-risk as possible.
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.example.emergencydemo"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.example.emergencydemo"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0-demo"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // Build-time configurable backend URL. The default targets
        // 127.0.0.1:3000, which is the RECOMMENDED primary connection method
        // for a USB-connected phone: run `adb reverse tcp:3000 tcp:3000` and
        // the phone can reach the backend on the Windows machine as if it
        // were local, with no Wi-Fi/VPN/firewall/IP guessing required.
        buildConfigField("String", "BACKEND_BASE_URL", "\"https://emergency-platform-demo.onrender.com\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        debug {
            isDebuggable = true
            // Cleartext HTTP (plain http://) is allowed ONLY in debug builds.
            // See src/debug/AndroidManifest.xml for the usesCleartextTraffic
            // override - the main manifest does not set it, so a release
            // build would not get cleartext HTTP.
        }
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
}
