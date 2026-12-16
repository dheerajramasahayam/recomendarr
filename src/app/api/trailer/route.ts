import { NextResponse } from 'next/server';
import { getMediaTrailer } from '@/lib/tmdb';

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const tmdbId = searchParams.get('tmdbId');
    const type = searchParams.get('type') as 'movie' | 'series' | null;
    const tmdbIdNum = tmdbId ? parseInt(tmdbId, 10) : NaN;

    if (!tmdbId || Number.isNaN(tmdbIdNum) || !type) {
        return NextResponse.json({ error: 'Missing or invalid tmdbId or type' }, { status: 400 });
    }

    const key = await getMediaTrailer(tmdbIdNum, type);
    return NextResponse.json({ key });
}
