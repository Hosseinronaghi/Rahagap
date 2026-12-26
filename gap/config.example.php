<?php
declare(strict_types=1);
return [
    'db_dsn' => 'mysql:host=localhost;dbname=raha_gap;charset=utf8mb4',
    'db_user' => 'CHANGE_ME',
    'db_password' => 'CHANGE_ME',
    // Optional WebRTC connectivity: configure your own STUN / coturn REST credentials.
    'rtc_stun_urls' => [],
    'rtc_turn_urls' => [],
    'rtc_turn_secret' => '',
    'firebase_android'=>[], // Optional: project_id, app_id, api_key, sender_id; private service account in gap/firebase-service-account.json
    'file_user_quota_bytes'=>104857680, // 100 MiB plus authentication tags
    'file_server_quota_bytes'=>1073742624, // 1 GiB; adjust to hosting capacity
    'trusted_proxy_ips'=>[], // Exact IPs of your reverse proxy only. It must overwrite X-Forwarded-Proto.
    'base_path' => '/gap',
    'setup_token' => 'REPLACE_WITH_LONG_RANDOM_SETUP_TOKEN',
    'session_idle_seconds' => 86400,
    'session_absolute_seconds' => 604800,
];
