# Third-party components

- Vazirmatn: SIL Open Font License 1.1. The license shipped with the web fonts is in `public_html/gap/assets/fonts/OFL.txt`; the same family is bundled as TTF in Android. https://github.com/rastikerdar/vazirmatn
- QR Code Generator 1.4.4, Kazuhiko Arase: MIT. Vendored in `public_html/gap/assets/qrcode.js`; its copyright and license header are retained. https://github.com/kazuhikoarase/qrcode-generator
- Kotlin 2.0.21, Jetpack Compose / Material 3, AndroidX Activity/WebKit/Lifecycle: Apache 2.0. Versions are pinned in Gradle files; transitive dependency metadata is supplied by their official Maven repositories.
- ZXing Android Embedded 4.3.0 / ZXing: Apache 2.0. Used only for activation QR camera scanning. https://github.com/journeyapps/zxing-android-embedded
- Gradle Wrapper 8.10.2: Apache 2.0. Official Gradle distribution is downloaded during build.

The project owner's license for Raha Gap itself is not newly assigned by this release.

## Optional Android background messaging (0.12)

Firebase Android SDK / firebase-messaging and the accompanying Google/AndroidX libraries are resolved through Gradle. Firebase Android SDK is published under Apache-2.0; consult the distributed dependency notices and https://github.com/firebase/firebase-android-sdk. Messaging is opt-in and requires the server owner's Firebase configuration. Google Play Services and the external FCM service have their own terms; no service-account credential is included in this source archive.
