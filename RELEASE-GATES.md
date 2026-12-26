# Raha Gap 1.1.0 | release checks

PHP/MySQL, web and Android use release 1.1.0. Schema 13; protocol 1. See VALIDATION-FA.md for local evidence. Tests live under gap/tests; CI definitions under .github/workflows. A CI workflow file is not proof that the hosted job ran.

Before general rollout:
1. Restore a coordinated backup of both roots, secrets and database in a separate environment. Compare counts and verify access to existing vaults.
2. Upgrade the previous signed APK in place on the affected Huawei and a second device. Verify activation, account, keyboard, back, toolbar, settings, friends and requests at different display scales, with and without a supported WebView bridge.
3. Exercise the update on staging, confirm version and schema, test two independent accounts. Test TURN across disjoint networks and notifications while foregrounded, backgrounded and closed. Check retention with scheduled maintenance and actual hosting quotas.
4. Publish only verified artifacts. Keep signing keys, credentials and runtime data off the public repository. Confirm your choice of reuse license and a private reporting channel.
