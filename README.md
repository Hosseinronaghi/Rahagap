# Raha Gap 1.1.0

Invite-only PHP/MySQL messenger, Persian RTL PWA and Android app. Release 1.1.0 fixes presence and quote expiry, adds group ownership transfer and viewport-aware read receipts, supports multiple queued texts per peer and separates protocol negotiation from product versioning.

See [RELEASE-1.1.0-FA.md](RELEASE-1.1.0-FA.md) for upgrade from 1.0.3 and [README-FA.md](README-FA.md) for hosting and configuration. Database schema stays at 13. See [VALIDATION-FA.md](VALIDATION-FA.md) for this release's evidence and [RELEASE-GATES.md](RELEASE-GATES.md) for its operational boundaries.

```bash
npm test
npm run build
cd android
./gradlew testReleaseUnitTest lintRelease assembleRelease
```

The canonical UI suite is `npm run test:ui` on a fresh, seeded local test installation with `RAHA_E2E=1`, `RAHA_TEST_URL` and `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. `npm run test:live` requires a separate fresh test database. Older version-named UI scripts are historical fixtures, not the 1.1.0 release gate. Never run integration scenarios against a production configuration.

Release APK builds are unsigned unless you apply your private signing configuration. Existing installations require the same APK certificate. The publisher key for signed server upgrades is separate. Neither private key is distributed in the public source or web bundle.

The server still delivers the Android web UI, and forward secrecy is not implemented. Physical Android devices, production notification providers, cross-network TURN and long-term field operation are separate verification scopes. No GitHub repository or user hosting was deployed during this build.

## Repository and release files

The source includes web and Android code and the Gradle wrapper. Download the signed Android APK, fresh server ZIP, and signed server upgrade from the release assets once published. The Android CI artifacts are for development: the debug APK and unsigned release APK are not the publisher-signed release.

If an integration run needs local synthetic fixtures, run `npm test` first. Fixtures are generated locally; never substitute production keys or user data.

The project owner has not selected a public reuse license for Raha Gap. Third-party components retain their respective terms; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Security reports: [SECURITY.md](SECURITY.md).
