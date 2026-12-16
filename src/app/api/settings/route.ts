import { NextRequest, NextResponse } from 'next/server';
import { getAllSavedSettings, saveSettings, isSetupComplete, getConfig } from '@/lib/config';
import { getSchedulerSnapshot, syncRecommendationScheduler } from '@/lib/scheduler';
import { SECRET_SETTINGS_KEYS } from '@/lib/settings-keys';
import cron from 'node-cron';

// GET /api/settings — returns current config and setup status
export async function GET() {
    try {
        const config = getConfig();
        const savedSettings = getAllSavedSettings();
        const setupComplete = isSetupComplete();
        const schedulerSnapshot = getSchedulerSnapshot();

        // Never send secret values to the browser — only whether they are set
        const redactedRaw: Record<string, string> = {};
        for (const [key, value] of Object.entries(savedSettings)) {
            redactedRaw[key] = SECRET_SETTINGS_KEYS.has(key) ? '' : value;
        }

        return NextResponse.json({
            setupComplete,
            config: {
                mediaServer: {
                    type: config.mediaServer.type,
                    url: config.mediaServer.url,
                    apiKey: config.mediaServer.apiKey ? '••••' + config.mediaServer.apiKey.slice(-4) : '',
                    hasApiKey: !!config.mediaServer.apiKey,
                },
                sonarr: {
                    url: config.sonarr.url,
                    apiKey: config.sonarr.apiKey ? '••••' + config.sonarr.apiKey.slice(-4) : '',
                    hasApiKey: !!config.sonarr.apiKey,
                },
                radarr: {
                    url: config.radarr.url,
                    apiKey: config.radarr.apiKey ? '••••' + config.radarr.apiKey.slice(-4) : '',
                    hasApiKey: !!config.radarr.apiKey,
                },
                seerr: {
                    url: config.seerr.url,
                    apiKey: config.seerr.apiKey ? '••••' + config.seerr.apiKey.slice(-4) : '',
                    hasApiKey: !!config.seerr.apiKey,
                    configured: !!(config.seerr.url && config.seerr.apiKey),
                },
                ai: {
                    enabled: config.ai.enabled,
                    providerUrl: config.ai.providerUrl,
                    apiKey: config.ai.apiKey ? '••••' + config.ai.apiKey.slice(-4) : '',
                    hasApiKey: !!config.ai.apiKey,
                    model: config.ai.model,
                },
                tmdb: {
                    hasApiKey: !!config.tmdb.apiKey,
                },
                scheduler: {
                    enabled: config.scheduler.enabled,
                    cronSchedule: config.scheduler.cronSchedule,
                    autoAdd: config.scheduler.autoAdd,
                    nextRun: schedulerSnapshot.nextRun,
                    active: schedulerSnapshot.active,
                },
                notifications: {
                    discordEnabled: config.notifications.discordEnabled,
                    hasDiscordWebhook: !!config.notifications.discordWebhookUrl,
                    telegramEnabled: config.notifications.telegramEnabled,
                    hasTelegramBotToken: !!config.notifications.telegramBotToken,
                    hasTelegramChatId: !!config.notifications.telegramChatId,
                    notifyOnRunComplete: config.notifications.notifyOnRunComplete,
                    notifyOnNewRecommendations: config.notifications.notifyOnNewRecommendations,
                    notifyOnErrors: config.notifications.notifyOnErrors,
                },
            },
            raw: redactedRaw,
        });
    } catch (err) {
        return NextResponse.json({ error: (err as Error).message }, { status: 500 });
    }
}

// PUT /api/settings — save settings
export async function PUT(request: NextRequest) {
    try {
        const body = await request.json();
        const { settings } = body;

        if (!settings || typeof settings !== 'object') {
            return NextResponse.json({ error: 'settings object required' }, { status: 400 });
        }

        const normalized: Record<string, string> = {};
        for (const [key, value] of Object.entries(settings)) {
            if (value !== undefined && value !== null) {
                normalized[key] = String(value);
            }
        }

        // The UI never receives secret values, so an empty secret means
        // "keep the existing one" rather than "clear it"
        for (const key of SECRET_SETTINGS_KEYS) {
            if (normalized[key] === '') {
                delete normalized[key];
            }
        }

        const schedulerEnabled = normalized.scheduler_enabled === 'true';
        if (schedulerEnabled && normalized.cron_schedule && !cron.validate(normalized.cron_schedule)) {
            return NextResponse.json({ error: 'Invalid cron schedule' }, { status: 400 });
        }

        saveSettings(normalized);
        syncRecommendationScheduler();

        return NextResponse.json({ success: true, saved: Object.keys(normalized).length });
    } catch (err) {
        return NextResponse.json({ error: (err as Error).message }, { status: 500 });
    }
}
