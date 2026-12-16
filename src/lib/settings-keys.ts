// Setting keys whose values are secrets. These are never returned to the
// browser in plaintext and an empty value on save means "keep existing".
export const SECRET_SETTINGS_KEYS: ReadonlySet<string> = new Set([
    'media_server_api_key',
    'plex_token',
    'sonarr_api_key',
    'radarr_api_key',
    'seerr_api_key',
    'ai_api_key',
    'tmdb_api_key',
    'discord_webhook_url',
    'telegram_bot_token',
]);
