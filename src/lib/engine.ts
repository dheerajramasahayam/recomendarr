import { createMediaServerConnector } from './media-server';
import { getRecommendationsForItem, getTmdbExternalIds, searchTmdb, discoverByFilters, getTmdbCredits, searchTmdbKeyword, discoverByKeywords, discoverByCrew } from './tmdb';
import { getAiRecommendations, generateTasteProfile, TasteProfile } from './ai-recommender';
import { addMovieToRadarr, getAllRadarrMovies } from './radarr';
import { addSeriesToSonarr, getAllSonarrSeries } from './sonarr';
import { isSeerrConfigured, getAllSeerrRequestedTmdbIds, requestMovieOnSeerr, requestSeriesOnSeerr } from './seerr';
import { addRecommendation, addLog, getFeedbackProfile, getRecommendations, updateRecommendationStatus } from './database';
import { getConfig } from './config';
import { notifyRunResult } from './notifications';
import type { FeedbackProfile, Recommendation, WatchedItem } from './types';

export interface EngineFilters {
    genres?: string[];
    language?: string;
    yearMin?: number;
    yearMax?: number;
    mediaType?: 'movie' | 'series' | 'all';
    vibePrompt?: string;
    minRating?: number;
    providers?: number[];
}

interface LibrarySets {
    radarrTmdbIds: Set<number>;
    radarrTitles: Set<string>;
    sonarrTvdbIds: Set<number>;
    sonarrTitles: Set<string>;
    seerrTmdbIds: Set<number>;
    watchedTitles: Set<string>;
}

async function inferPreferredLanguages(items: WatchedItem[]): Promise<string[]> {
    const counts = new Map<string, number>();

    for (const item of items.slice(0, 10)) {
        let language = item.language?.toLowerCase();

        if (!language) {
            try {
                const type = item.mediaType === 'movie' ? 'movie' : 'tv';
                const tmdbResult = await searchTmdb(item.title, type);
                language = tmdbResult?.original_language?.toLowerCase();
                if (language) {
                    item.language = language;
                }
            } catch {
                // Ignore lookup failures while building language preferences
            }
        }

        if (!language) {
            continue;
        }

        counts.set(language, (counts.get(language) || 0) + 1);
    }

    const rankedLanguages = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([language]) => language);

    const nonEnglish = rankedLanguages.filter((language) => language !== 'en');
    return nonEnglish.length > 0
        ? [...nonEnglish, ...rankedLanguages.filter((language) => language === 'en')]
        : rankedLanguages;
}

// ============================================
// Recommendation Engine — Orchestrator
// ============================================

export interface RunResult {
    watchedCount: number;
    tmdbRecommendations: number;
    aiRecommendations: number;
    totalNew: number;
    addedToArr: number;
    errors: string[];
}

let isRunning = false;

function scoreRecommendation(
    rec: Recommendation,
    feedbackProfile: FeedbackProfile,
    preferredLanguages: string[] = []
): number {
    let score = rec.voteAverage ? rec.voteAverage / 10 : 0;

    if (rec.source === 'ai') score += 0.4;

    const recGenres = (rec.genres || []).map((genre) => genre.toLowerCase());
    for (const genre of feedbackProfile.preferredGenres) {
        if (recGenres.includes(genre)) score += 1.25;
    }
    for (const genre of feedbackProfile.avoidedGenres) {
        if (recGenres.includes(genre)) score -= 1.5;
    }

    if (feedbackProfile.preferredMediaTypes.includes(rec.mediaType)) score += 0.75;
    if (feedbackProfile.avoidedMediaTypes.includes(rec.mediaType)) score -= 1.0;

    if (rec.year && feedbackProfile.feedbackReasons.too_old && rec.year < 2005) {
        score -= Math.min(2, feedbackProfile.feedbackReasons.too_old * 0.4);
    }

    if (feedbackProfile.rejectedTitles.includes(rec.title.toLowerCase())) {
        score -= 100;
    }

    const recLanguage = rec.language?.toLowerCase();
    if (recLanguage && preferredLanguages.includes(recLanguage)) {
        score += recLanguage === 'en' ? 0.2 : 0.9;
    }

    if (
        recLanguage === 'en' &&
        preferredLanguages.some((language) => language !== 'en') &&
        !preferredLanguages.includes('en')
    ) {
        score -= 0.5;
    }

    return score;
}

export function getIsRunning(): boolean {
    return isRunning;
}

export async function runRecommendationEngine(
    filters?: EngineFilters,
    source: 'manual' | 'scheduled' = 'manual'
): Promise<RunResult> {
    if (isRunning) {
        throw new Error('Recommendation engine is already running');
    }

    isRunning = true;
    const result: RunResult = {
        watchedCount: 0,
        tmdbRecommendations: 0,
        aiRecommendations: 0,
        totalNew: 0,
        addedToArr: 0,
        errors: [],
    };

    try {
        addLog({
            level: 'INFO',
            message: `🚀 Starting recommendation engine run (${source})`,
            source: 'engine',
            details: JSON.stringify({ event: 'run_start', source }),
        });

        // Step 0: Pre-fetch full Sonarr & Radarr libraries for duplicate checking
        const library: LibrarySets = {
            radarrTmdbIds: new Set<number>(),
            radarrTitles: new Set<string>(),
            sonarrTvdbIds: new Set<number>(),
            sonarrTitles: new Set<string>(),
            seerrTmdbIds: new Set<number>(),
            watchedTitles: new Set<string>(),
        };

        try {
            const radarrMovies = await getAllRadarrMovies();
            for (const m of radarrMovies) {
                if (m.tmdbId) library.radarrTmdbIds.add(m.tmdbId);
                library.radarrTitles.add(m.title.toLowerCase());
            }
            addLog({ level: 'INFO', message: `📚 Loaded ${radarrMovies.length} movies from Radarr library`, source: 'engine' });
        } catch (err) {
            addLog({ level: 'WARN', message: `Could not load Radarr library: ${(err as Error).message}`, source: 'engine' });
        }

        try {
            const sonarrSeries = await getAllSonarrSeries();
            for (const s of sonarrSeries) {
                if (s.tvdbId) library.sonarrTvdbIds.add(s.tvdbId);
                library.sonarrTitles.add(s.title.toLowerCase());
            }
            addLog({ level: 'INFO', message: `📚 Loaded ${sonarrSeries.length} series from Sonarr library`, source: 'engine' });
        } catch (err) {
            addLog({ level: 'WARN', message: `Could not load Sonarr library: ${(err as Error).message}`, source: 'engine' });
        }

        try {
            if (isSeerrConfigured()) {
                const seerrIds = await getAllSeerrRequestedTmdbIds();
                for (const id of seerrIds) library.seerrTmdbIds.add(id);
                addLog({ level: 'INFO', message: `📚 Loaded ${seerrIds.size} existing requests from Seerr`, source: 'engine' });
            }
        } catch (err) {
            addLog({ level: 'WARN', message: `Could not load Seerr requests: ${(err as Error).message}`, source: 'engine' });
        }

        // Step 1: Fetch watch history
        const connector = createMediaServerConnector();
        let watchHistory: WatchedItem[];

        try {
            const cfg = getConfig();
            watchHistory = await connector.getWatchHistory(cfg.app.watchHistoryLimit);
            result.watchedCount = watchHistory.length;
            // Add watched titles to the exclusion set
            for (const w of watchHistory) {
                library.watchedTitles.add(w.title.toLowerCase());
            }
            addLog({ level: 'INFO', message: `📺 Found ${watchHistory.length} watched items`, source: 'engine' });
        } catch (err) {
            const msg = `Failed to fetch watch history: ${(err as Error).message}`;
            result.errors.push(msg);
            addLog({ level: 'ERROR', message: msg, source: 'engine' });
            return result;
        }

        if (watchHistory.length === 0) {
            addLog({ level: 'WARN', message: 'No watch history found. Skipping.', source: 'engine' });
            return result;
        }

        // Step 2: Get TMDb recommendations
        const allTmdbRecs: Recommendation[] = [];
        const cfg = getConfig();

        // Filter watch history by media type if filter is set
        let filteredHistory = watchHistory;
        if (filters?.mediaType && filters.mediaType !== 'all') {
            filteredHistory = watchHistory.filter(item => item.mediaType === filters.mediaType);
            if (filteredHistory.length === 0) filteredHistory = watchHistory; // fallback
            addLog({ level: 'INFO', message: `🔍 Filtered watch history to ${filteredHistory.length} ${filters.mediaType} items`, source: 'engine' });
        }

        const maxPerItem = Math.ceil(cfg.app.maxRecommendationsPerRun / Math.min(filteredHistory.length, 10));

        // Smart Sampling: create a diverse mix of highest-rated, rewatched, and recent items
        const scoredHistory = filteredHistory.map(item => {
            const ratingScore = item.rating ? item.rating * 2 : 0; // rating usually 0-10, so 0-20 points
            const playScore = item.playCount ? Math.min(item.playCount, 5) : 0; // up to 5 points
            const recencyScore = item.lastPlayedDate 
                ? Math.max(0, 5 - (Date.now() - new Date(item.lastPlayedDate).getTime()) / (1000 * 60 * 60 * 24 * 30)) // up to 5 points (decay over 5 months)
                : 0;
            return { item, score: ratingScore + playScore + recencyScore + Math.random() * 2 };
        });
        
        // Sort by score desc to get the most significant items
        scoredHistory.sort((a, b) => b.score - a.score);
        
        // Take top 10 from scored history
        const sampledItems = scoredHistory.slice(0, 10).map(s => s.item);
        addLog({ level: 'INFO', message: `🎲 Smart sampled ${sampledItems.length} items to generate baseline recommendations`, source: 'engine' });

        const preferredLanguages = filters?.language && filters.language !== 'all'
            ? [filters.language.toLowerCase()]
            : await inferPreferredLanguages(sampledItems);
        if (preferredLanguages.length > 0) {
            addLog({
                level: 'INFO',
                message: `🌐 Language preference signal detected: ${preferredLanguages.join(', ')}`,
                source: 'engine',
            });
        }

        for (const item of sampledItems) {
            try {
                const recs = await getRecommendationsForItem(item, maxPerItem);
                allTmdbRecs.push(...recs);
            } catch (err) {
                result.errors.push(`TMDb error for "${item.title}": ${(err as Error).message}`);
            }
        }

        // Step 2b: Filter-driven discovery via TMDb /discover endpoint
        if (
            (filters && (filters.genres?.length || filters.yearMin || filters.yearMax || (filters.language && filters.language !== 'all') || (filters.mediaType && filters.mediaType !== 'all')))
            || preferredLanguages.length > 0
        ) {
            try {
                addLog({ level: 'INFO', message: `🔍 Running filter-driven TMDb discovery...`, source: 'engine' });
                const discoverRecs = await discoverByFilters({
                    genres: filters?.genres,
                    language: filters?.language,
                    preferredLanguages,
                    yearMin: filters?.yearMin,
                    yearMax: filters?.yearMax,
                    mediaType: filters?.mediaType,
                    minRating: filters?.minRating,
                    providers: filters?.providers,
                }, cfg.app.maxRecommendationsPerRun);
                allTmdbRecs.push(...discoverRecs);
                addLog({ level: 'INFO', message: `🔍 Filter discovery added ${discoverRecs.length} recommendations`, source: 'engine' });
            } catch (err) {
                result.errors.push(`TMDb discover error: ${(err as Error).message}`);
            }
        }

        result.tmdbRecommendations = allTmdbRecs.length;
        addLog({ level: 'INFO', message: `🎯 TMDb found ${allTmdbRecs.length} recommendations`, source: 'engine' });

        // Step 2c: Creator Following (Director extraction for Top 2 movies)
        try {
            const topMovies = scoredHistory.filter(s => s.item.mediaType === 'movie' && s.item.tmdbId).slice(0, 2);
            for (const s of topMovies) {
                const credits = await getTmdbCredits(s.item.tmdbId!, 'movie');
                if (credits && credits.crew) {
                    const director = credits.crew.find((crewMember) => crewMember.job === 'Director');
                    if (director) {
                        addLog({ level: 'INFO', message: `🎬 Creator Following: Discovering works by ${director.name} (from ${s.item.title})`, source: 'engine' });
                        const directorRecs = await discoverByCrew(director.id, 'movie', director.name, 3, preferredLanguages);
                        allTmdbRecs.push(...directorRecs);
                    }
                }
            }
        } catch (err) {
            result.errors.push(`Creator following error: ${(err as Error).message}`);
        }

        const feedbackProfile = getFeedbackProfile();

        // Step 3: Get AI recommendations (with Taste Profile generation)
        let aiRecs: Recommendation[] = [];
        let tasteProfile: TasteProfile | null = null;
        const aiCfg = getConfig().ai;
        if (aiCfg.enabled) {
            try {
                addLog({ level: 'INFO', message: `🧠 Generating Taste Profile...`, source: 'engine' });
                tasteProfile = await generateTasteProfile(watchHistory);
                
                const rejectedTitles = feedbackProfile.rejectedTitles;

                aiRecs = await getAiRecommendations(watchHistory, tasteProfile, 10, filters, rejectedTitles, feedbackProfile);
                result.aiRecommendations = aiRecs.length;
                addLog({ level: 'INFO', message: `🤖 AI generated ${aiRecs.length} recommendations`, source: 'engine' });
            } catch (err) {
                result.errors.push(`AI error: ${(err as Error).message}`);
            }
        }

        // Step 3b: Dynamic Keyword Discovery
        if (tasteProfile && tasteProfile.keywords && tasteProfile.keywords.length > 0) {
            try {
                addLog({ level: 'INFO', message: `🔍 Running dynamic keyword discovery for: ${tasteProfile.keywords.join(', ')}`, source: 'engine' });
                const keywordIds: number[] = [];
                for (const kw of tasteProfile.keywords) {
                    const id = await searchTmdbKeyword(kw);
                    if (id) keywordIds.push(id);
                }
                if (keywordIds.length > 0) {
                    const kwMovieRecs = await discoverByKeywords(keywordIds, 'movie', 5, preferredLanguages);
                    const kwTvRecs = await discoverByKeywords(keywordIds, 'series', 5, preferredLanguages);
                    allTmdbRecs.push(...kwMovieRecs, ...kwTvRecs);
                    addLog({ level: 'INFO', message: `🔍 Keyword discovery added ${kwMovieRecs.length + kwTvRecs.length} recommendations`, source: 'engine' });
                }
            } catch (err) {
                result.errors.push(`Keyword discovery error: ${(err as Error).message}`);
            }
        }

        // Step 4: Merge, deduplicate, and save
        const allRecs = [...allTmdbRecs, ...aiRecs]
            .toSorted((a, b) => scoreRecommendation(b, feedbackProfile, preferredLanguages) - scoreRecommendation(a, feedbackProfile, preferredLanguages));
        const seen = new Set<string>();
        const uniqueRecs: Recommendation[] = [];

        // Cache TMDb title lookups within this run so repeated titles don't re-hit the API
        const tmdbLookupCache = new Map<string, Awaited<ReturnType<typeof searchTmdb>>>();
        const lookupTmdb = async (title: string, type: 'movie' | 'tv') => {
            const cacheKey = `${type}:${title.toLowerCase()}`;
            if (!tmdbLookupCache.has(cacheKey)) {
                tmdbLookupCache.set(cacheKey, await searchTmdb(title, type));
            }
            return tmdbLookupCache.get(cacheKey) || null;
        };

        for (const rec of allRecs) {
            const key = rec.tmdbId ? `tmdb:${rec.tmdbId}` : `title:${rec.title.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);

            // Resolve missing metadata (poster, overview, genres) via TMDb
            if (!rec.posterUrl || !rec.tmdbId || !rec.language || !rec.genres?.length || !rec.overview || !rec.voteAverage) {
                const type = rec.mediaType === 'movie' ? 'movie' : 'tv';
                const tmdbResult = await lookupTmdb(rec.title, type);

                if (tmdbResult) {
                    rec.tmdbId = tmdbResult.id;
                    rec.language = rec.language || tmdbResult.original_language;
                    rec.overview = rec.overview || tmdbResult.overview;
                    rec.posterUrl = rec.posterUrl || (tmdbResult.poster_path
                        ? `https://image.tmdb.org/t/p/w500${tmdbResult.poster_path}`
                        : undefined);
                    rec.voteAverage = rec.voteAverage || tmdbResult.vote_average;
                    rec.genres = rec.genres?.length ? rec.genres : (
                        tmdbResult.genre_ids?.map((id: number) => {
                            const GENRE_MAP: Record<number, string> = {
                                28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy',
                                80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family',
                                14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
                                9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 53: 'Thriller',
                                10752: 'War', 37: 'Western', 10759: 'Action & Adventure',
                                10765: 'Sci-Fi & Fantasy',
                            };
                            return GENRE_MAP[id] || '';
                        }).filter(Boolean)
                    );
                    rec.year = rec.year || (tmdbResult.release_date
                        ? parseInt(tmdbResult.release_date.substring(0, 4))
                        : tmdbResult.first_air_date
                            ? parseInt(tmdbResult.first_air_date.substring(0, 4))
                            : undefined);
                }
            }

            // Check if already in Sonarr/Radarr library (using pre-fetched sets)
            let alreadyExists = false;
            const titleLower = rec.title.toLowerCase();

            if (rec.mediaType === 'movie') {
                // Check by TMDb ID first, then by title
                if (rec.tmdbId && library.radarrTmdbIds.has(rec.tmdbId)) {
                    alreadyExists = true;
                } else if (library.radarrTitles.has(titleLower)) {
                    alreadyExists = true;
                }
            } else if (rec.mediaType === 'series') {
                // Resolve TVDB ID if needed
                if (!rec.tvdbId && rec.tmdbId) {
                    try {
                        const ext = await getTmdbExternalIds(rec.tmdbId, 'tv');
                        rec.tvdbId = ext.tvdb_id;
                    } catch { /* ignore */ }
                }
                // Check by TVDB ID first, then by title
                if (rec.tvdbId && library.sonarrTvdbIds.has(rec.tvdbId)) {
                    alreadyExists = true;
                } else if (library.sonarrTitles.has(titleLower)) {
                    alreadyExists = true;
                }
            }

            // Also skip if already requested through Seerr
            if (rec.tmdbId && library.seerrTmdbIds.has(rec.tmdbId)) {
                alreadyExists = true;
            }

            // Also skip if title matches something already watched
            if (library.watchedTitles.has(titleLower)) {
                alreadyExists = true;
            }
            if (feedbackProfile.rejectedTitles.includes(titleLower)) {
                alreadyExists = true;
            }

            if (alreadyExists) {
                addLog({ level: 'DEBUG', message: `Skipping "${rec.title}" — already in library or watched`, source: 'engine' });
                continue;
            }

            // Apply user filters
            if (filters) {
                // Genre filter
                if (filters.genres && filters.genres.length > 0) {
                    const recGenres = (rec.genres || []).map(g => g.toLowerCase());
                    const matchesGenre = filters.genres.some((fg: string) => recGenres.includes(fg.toLowerCase()));
                    if (!matchesGenre) {
                        addLog({ level: 'DEBUG', message: `Filtered out "${rec.title}" — does not match genre filter`, source: 'engine' });
                        continue;
                    }
                }
                if (filters.language && filters.language !== 'all') {
                    if (!rec.language || rec.language.toLowerCase() !== filters.language.toLowerCase()) {
                        addLog({ level: 'DEBUG', message: `Filtered out "${rec.title}" — language ${rec.language} doesn't match filter ${filters.language}`, source: 'engine' });
                        continue;
                    }
                }

                // Year range filter
                if (rec.year) {
                    if (filters.yearMin && rec.year < filters.yearMin) {
                        addLog({ level: 'DEBUG', message: `Filtered out "${rec.title}" (${rec.year}) — before year range`, source: 'engine' });
                        continue;
                    }
                    if (filters.yearMax && rec.year > filters.yearMax) {
                        addLog({ level: 'DEBUG', message: `Filtered out "${rec.title}" (${rec.year}) — after year range`, source: 'engine' });
                        continue;
                    }
                }
                // Media type filter
                if (filters.mediaType && filters.mediaType !== 'all' && rec.mediaType !== filters.mediaType) {
                    addLog({ level: 'DEBUG', message: `Filtered out "${rec.title}" — type ${rec.mediaType} doesn't match filter ${filters.mediaType}`, source: 'engine' });
                    continue;
                }
            }

            // Save to DB
            addRecommendation(rec);
            uniqueRecs.push(rec);
        }

        result.totalNew = uniqueRecs.length;
        addLog({ level: 'INFO', message: `💾 Saved ${uniqueRecs.length} new unique recommendations`, source: 'engine' });

        // Step 5: Auto-add if configured
        const schedulerCfg = getConfig().scheduler;
        if (schedulerCfg.autoAdd) {
            const useSeerr = isSeerrConfigured();
            for (const rec of uniqueRecs) {
                try {
                    if (useSeerr && rec.tmdbId) {
                        const res = rec.mediaType === 'movie'
                            ? await requestMovieOnSeerr(rec.tmdbId, rec.title)
                            : await requestSeriesOnSeerr(rec.tmdbId, rec.title);
                        if (res.success) {
                            updateRecommendationStatus(rec.id!, 'added');
                            result.addedToArr++;
                        }
                    } else if (rec.mediaType === 'movie' && rec.tmdbId) {
                        const res = await addMovieToRadarr(rec.tmdbId);
                        if (res.success) {
                            updateRecommendationStatus(rec.id!, 'added');
                            result.addedToArr++;
                        }
                    } else if (rec.mediaType === 'series' && rec.tvdbId) {
                        const res = await addSeriesToSonarr(rec.tvdbId);
                        if (res.success) {
                            updateRecommendationStatus(rec.id!, 'added');
                            result.addedToArr++;
                        }
                    }
                } catch (err) {
                    result.errors.push(`Add error for "${rec.title}": ${(err as Error).message}`);
                }
            }
            addLog({
                level: 'INFO',
                message: `📥 Auto-added ${result.addedToArr} items via ${useSeerr ? 'Seerr' : 'Sonarr/Radarr'}`,
                source: 'engine',
            });
        }

        addLog({
            level: 'INFO',
            message: `✅ Run complete (${source}): ${result.totalNew} new recommendations, ${result.addedToArr} added`,
            source: 'engine',
            details: JSON.stringify({
                event: 'run_complete',
                source,
                totalNew: result.totalNew,
                addedToArr: result.addedToArr,
                errors: result.errors.length,
            }),
        });

        await notifyRunResult(result, source);

        return result;
    } finally {
        isRunning = false;
    }
}

// Approve and add a single recommendation
export interface AddOptions {
    qualityProfileId?: number;
    rootFolderPath?: string;
    searchForContent?: boolean;
}

export async function approveAndAdd(
    recommendationId: string,
    options: AddOptions = {}
): Promise<{ success: boolean; message: string }> {
    const recs = getRecommendations();
    const rec = recs.find((r) => r.id === recommendationId);
    if (!rec) return { success: false, message: 'Recommendation not found' };

    const useSeerr = isSeerrConfigured();

    try {
        if (rec.mediaType === 'movie') {
            // Preferred path: request through Seerr, which forwards to Radarr
            if (useSeerr && rec.tmdbId) {
                const result = await requestMovieOnSeerr(rec.tmdbId, rec.title);
                if (result.success) {
                    updateRecommendationStatus(recommendationId, 'added');
                }
                return result;
            }

            // Use title-based Radarr lookup to verify correct movie
            const { lookupMovieByTerm } = await import('./radarr');
            const searchResults = await lookupMovieByTerm(rec.title);

            // Find the best match by title
            let matchedMovie = searchResults.find(
                (m: Record<string, unknown>) =>
                    (m.title as string || '').toLowerCase() === rec.title.toLowerCase()
            );

            // If no exact match, try fuzzy on first result
            if (!matchedMovie && searchResults.length > 0) {
                const firstResult = searchResults[0] as Record<string, unknown>;
                const firstTitle = (firstResult.title as string || '').toLowerCase();
                const recTitle = rec.title.toLowerCase();
                if (firstTitle.includes(recTitle) || recTitle.includes(firstTitle)) {
                    matchedMovie = firstResult;
                }
            }

            if (matchedMovie) {
                const correctTmdbId = matchedMovie.tmdbId as number;
                if (correctTmdbId) {
                    addLog({
                        level: 'INFO',
                        message: `Radarr matched "${rec.title}" → "${matchedMovie.title}" (tmdb:${correctTmdbId})`,
                        source: 'engine'
                    });

                    const result = await addMovieToRadarr(
                        correctTmdbId,
                        options.qualityProfileId,
                        options.rootFolderPath,
                        options.searchForContent
                    );
                    if (result.success) {
                        updateRecommendationStatus(recommendationId, 'added');
                        return { success: true, message: result.message };
                    }
                    return result;
                }
            }

            // Fallback: use TMDb ID directly if title search didn't work
            if (rec.tmdbId) {
                addLog({
                    level: 'WARN',
                    message: `Title search didn't match for "${rec.title}", falling back to tmdb:${rec.tmdbId}`,
                    source: 'engine'
                });
                const result = await addMovieToRadarr(
                    rec.tmdbId,
                    options.qualityProfileId,
                    options.rootFolderPath,
                    options.searchForContent
                );
                if (result.success) {
                    updateRecommendationStatus(recommendationId, 'added');
                    return { success: true, message: result.message };
                }
                return result;
            }
            return { success: false, message: `Could not find "${rec.title}" in Radarr lookup` };
        } else if (rec.mediaType === 'series') {
            // Preferred path: request through Seerr, which forwards to Sonarr
            if (useSeerr && rec.tmdbId) {
                const result = await requestSeriesOnSeerr(rec.tmdbId, rec.title);
                if (result.success) {
                    updateRecommendationStatus(recommendationId, 'added');
                }
                return result;
            }

            // Use title-based Sonarr lookup (more reliable than TMDb's TVDb IDs)
            const { lookupSeriesByTerm } = await import('./sonarr');
            const searchResults = await lookupSeriesByTerm(rec.title);

            // Find the best match by title
            let matchedSeries = searchResults.find(
                (s: Record<string, unknown>) =>
                    (s.title as string || '').toLowerCase() === rec.title.toLowerCase()
            );

            // If no exact match, try a fuzzy match on the first result
            if (!matchedSeries && searchResults.length > 0) {
                const firstResult = searchResults[0] as Record<string, unknown>;
                const firstTitle = (firstResult.title as string || '').toLowerCase();
                const recTitle = rec.title.toLowerCase();
                // Only accept if the title is reasonably similar
                if (firstTitle.includes(recTitle) || recTitle.includes(firstTitle)) {
                    matchedSeries = firstResult;
                }
            }

            if (!matchedSeries) {
                // Fallback: try TVDb lookup if available
                if (rec.tvdbId) {
                    const result = await addSeriesToSonarr(
                        rec.tvdbId,
                        options.qualityProfileId,
                        options.rootFolderPath,
                        options.searchForContent
                    );
                    if (result.success) {
                        updateRecommendationStatus(recommendationId, 'added');
                    }
                    return result;
                }
                return { success: false, message: `Could not find "${rec.title}" in Sonarr lookup` };
            }

            // Use the TVDb ID from Sonarr's own lookup (most reliable)
            const correctTvdbId = matchedSeries.tvdbId as number;
            if (!correctTvdbId) {
                return { success: false, message: `No TVDb ID found for "${rec.title}"` };
            }

            addLog({
                level: 'INFO',
                message: `Sonarr matched "${rec.title}" → "${matchedSeries.title}" (tvdb:${correctTvdbId})`,
                source: 'engine'
            });

            const result = await addSeriesToSonarr(
                correctTvdbId,
                options.qualityProfileId,
                options.rootFolderPath,
                options.searchForContent
            );
            if (result.success) {
                updateRecommendationStatus(recommendationId, 'added');
                return { success: true, message: result.message };
            }
            return result;
        }
        return { success: false, message: 'Unknown media type' };
    } catch (err) {
        return { success: false, message: (err as Error).message };
    }
}
