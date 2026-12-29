const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withGradleProperties,
  withAppBuildGradle,
  withDangerousMod,
} = require('expo/config-plugins');

const PROGUARD_MARKER = '# UltimateHealth Play Store R8 Rules';

const PROGUARD_RULES = `
${PROGUARD_MARKER}
# react-native-worklets
-keep class com.swmansion.worklets.** { *; }

# Preserve line numbers and source file info for crash reporting / Play Console deobfuscation
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Preserve @Keep and @DoNotStrip annotated classes/members
-keep @androidx.annotation.Keep class * { *; }
-keepclassmembers class * {
    @androidx.annotation.Keep *;
}
-keep @com.facebook.proguard.annotations.DoNotStrip class * { *; }
-keepclassmembers class * {
    @com.facebook.proguard.annotations.DoNotStrip *;
}

# React Native & Hermes
-keep class com.facebook.react.bridge.** { *; }
-keep class com.facebook.react.uimanager.** { *; }
-keep class com.facebook.hermes.** { *; }
-keep class com.facebook.jni.** { *; }

# Expo Modules
-keep class expo.modules.core.** { *; }

# Suppress harmless warnings from optional transitive dependencies
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn java.lang.invoke.StringConcatFactory
`;

/**
 * Removes unused expo-audio foreground services (which trigger Google Play's
 * Android 15 BOOT_COMPLETED restricted foreground service warning) and
 * enables R8 optimization/obfuscation with safe keep rules in release builds.
 */
function withPlayStoreFixes(config) {
  config = withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    manifest.$ = manifest.$ || {};
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }

    manifest['uses-permission'] = manifest['uses-permission'] || [];
    const permsToRemove = [
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.FOREGROUND_SERVICE_MICROPHONE',
    ];
    for (const perm of permsToRemove) {
      const existing = manifest['uses-permission'].find(
        (p) => p.$ && p.$['android:name'] === perm
      );
      if (existing) {
        existing.$['tools:node'] = 'remove';
      } else {
        manifest['uses-permission'].push({
          $: { 'android:name': perm, 'tools:node': 'remove' },
        });
      }
    }

    const app = manifest.application && manifest.application[0];
    if (app) {
      app.service = app.service || [];
      const servicesToRemove = [
        'expo.modules.audio.service.AudioControlsService',
        'expo.modules.audio.service.AudioRecordingService',
      ];
      for (const svc of servicesToRemove) {
        const existing = app.service.find(
          (s) => s.$ && s.$['android:name'] === svc
        );
        if (existing) {
          existing.$['tools:node'] = 'remove';
        } else {
          app.service.push({
            $: { 'android:name': svc, 'tools:node': 'remove' },
          });
        }
      }
    }

    return config;
  });

  config = withGradleProperties(config, (config) => {
    const props = [
      { key: 'android.enableMinifyInReleaseBuilds', value: 'true' },
      { key: 'android.enableShrinkResourcesInReleaseBuilds', value: 'true' },
    ];
    for (const { key, value } of props) {
      const existing = config.modResults.find(
        (item) => item.type === 'property' && item.key === key
      );
      if (existing) {
        existing.value = value;
      } else {
        config.modResults.push({ type: 'property', key, value });
      }
    }
    return config;
  });

  config = withAppBuildGradle(config, (config) => {
    config.modResults.contents = config.modResults.contents.replace(
      'getDefaultProguardFile("proguard-android.txt")',
      'getDefaultProguardFile("proguard-android-optimize.txt")'
    );
    return config;
  });

  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const proguardPath = path.join(
        config.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro'
      );
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes(PROGUARD_MARKER)) {
          fs.writeFileSync(proguardPath, current.trimEnd() + '\n' + PROGUARD_RULES, 'utf8');
        }
      }
      return config;
    },
  ]);

  return config;
}

module.exports = withPlayStoreFixes;
