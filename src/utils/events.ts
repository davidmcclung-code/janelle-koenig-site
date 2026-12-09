import type { EventItem } from '../types';

/**
 * Normalizes Google Sheet URLs. If a standard Google Sheets document link
 * (e.g. /edit or /view) is provided, converts it to Google's real-time gviz CSV export endpoint.
 */
export function getSheetCSVUrl(url: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  // Standard Google Sheets doc URL: https://docs.google.com/spreadsheets/d/<ID>/...
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && !trimmed.includes('/pub') && !trimmed.includes('output=csv') && !trimmed.includes('tqx=out:csv')) {
    const sheetId = match[1];
    // Check if gid is present
    const gidMatch = trimmed.match(/[#&?]gid=([0-9]+)/);
    const gid = gidMatch ? gidMatch[1] : '0';
    return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&gid=${gid}`;
  }
  return trimmed;
}

/**
 * Parses raw CSV text safely adhering to basic RFC 4180 rules (quoted strings, commas inside quotes, escaped quotes).
 */
export function parseCSV(csvText: string): Record<string, string>[] {
  const rawRows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      currentRow.push(currentCell.trim());
      currentCell = '';
      if (currentRow.some((cell) => cell.length > 0)) {
        rawRows.push(currentRow);
      }
      currentRow = [];
    } else {
      currentCell += char;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rawRows.push(currentRow);
    }
  }

  if (rawRows.length < 2) return [];

  const headers = rawRows[0].map((h) =>
    h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')
  );

  const rows: Record<string, string>[] = [];
  for (let i = 1; i < rawRows.length; i++) {
    const values = rawRows[i];
    if (values.every((v) => !v)) continue;

    const rowObj: Record<string, string> = {};
    headers.forEach((header, index) => {
      if (header) {
        rowObj[header] = values[index] ?? '';
      }
    });
    rows.push(rowObj);
  }

  return rows;
}

const MONTH_NAMES = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'
];

/**
 * Parses date string (e.g. YYYY-MM-DD or MM/DD/YYYY) into local Date object.
 */
export function parseEventDate(dateStr: string): Date | null {
  if (!dateStr || !dateStr.trim()) return null;
  const cleaned = dateStr.trim();

  // Check YYYY-MM-DD format
  const isoMatch = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    return new Date(year, month, day, 23, 59, 59, 999);
  }

  // Check DD-MM-YYYY format
  const dmyMatch = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10) - 1;
    const year = parseInt(dmyMatch[3], 10);
    return new Date(year, month, day, 23, 59, 59, 999);
  }

  const parsed = new Date(cleaned);
  if (!isNaN(parsed.getTime())) {
    // Set to end of the day in local time so event doesn't disappear prematurely on the day of the show
    parsed.setHours(23, 59, 59, 999);
    return parsed;
  }

  return null;
}

function normalizeTicketUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed === '#') return '#';
  if (/^(https?:\/\/|\/|#)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Transforms parsed CSV rows into typed, sorted EventItem objects, excluding past events.
 */
export function processEventsFromCSV(csvText: string, referenceDate: Date = new Date()): EventItem[] {
  const rows = parseCSV(csvText);
  const events: (EventItem & { _timestamp: number })[] = [];

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];

    // Find date field flexibly
    const rawDate =
      row['date'] ||
      row['eventdate'] ||
      row['showdate'] ||
      '';

    const eventDate = parseEventDate(rawDate);
    if (!eventDate) continue;

    // Filter out past events (eventDate was set to 23:59:59 on the event day)
    if (eventDate.getTime() < referenceDate.getTime()) {
      continue;
    }

    const title =
      row['title'] ||
      row['eventname'] ||
      row['event'] ||
      row['name'] ||
      'Live Show';

    const venue = row['venue'] || '';
    const location = row['location'] || row['city'] || '';
    const ticketUrl = normalizeTicketUrl(
      row['ticketurl'] ||
        row['tickets'] ||
        row['ticketlink'] ||
        row['link'] ||
        row['url'] ||
        '#'
    );

    const soldOutRaw = (
      row['soldout'] ||
      row['issoldout'] ||
      row['status'] ||
      ''
    ).trim().toLowerCase();

    const isSoldOut =
      soldOutRaw === 'true' ||
      soldOutRaw === 'yes' ||
      soldOutRaw === '1' ||
      soldOutRaw === 'y' ||
      soldOutRaw === 'sold out' ||
      soldOutRaw === 'soldout';

    const day = String(eventDate.getDate()).padStart(2, '0');
    const month = MONTH_NAMES[eventDate.getMonth()] || 'TBA';
    const year = String(eventDate.getFullYear());

    events.push({
      id: `sheet-event-${index}-${day}-${month}-${year}`,
      day,
      month,
      year,
      title,
      venue,
      location,
      ticketUrl,
      isSoldOut,
      status: isSoldOut ? 'soldout' : 'onsale',
      _timestamp: eventDate.getTime(),
    });
  }

  // Sort upcoming events chronologically ascending
  events.sort((a, b) => a._timestamp - b._timestamp);

  // Return clean EventItem array without internal _timestamp
  return events.map(({ _timestamp, ...event }) => event);
}

let cachedSheetUrl: string | null = null;
let cachedBuildEventsPromise: Promise<EventItem[]> | null = null;

/**
 * Fetches live upcoming events from the configured Google Sheet during build,
 * caching the result per build pass so both BaseHead JSON-LD and ShowsSection share it.
 */
export async function fetchBuildEvents(
  sheetUrl: string,
  fallbackEvents: EventItem[] = [],
): Promise<{ events: EventItem[]; effectiveSheetUrl: string }> {
  const effectiveSheetUrl = getSheetCSVUrl(sheetUrl || '');
  if (!effectiveSheetUrl) {
    return { events: fallbackEvents, effectiveSheetUrl: '' };
  }

  if (cachedSheetUrl !== effectiveSheetUrl || !cachedBuildEventsPromise) {
    cachedSheetUrl = effectiveSheetUrl;
    cachedBuildEventsPromise = (async () => {
      try {
        const res = await fetch(effectiveSheetUrl, {
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const csvText = await res.text();
          return processEventsFromCSV(csvText);
        }
      } catch (err) {
        console.warn('Could not fetch Google Sheet events during build, using fallback:', err);
      }
      return fallbackEvents;
    })();
  }

  return {
    events: await cachedBuildEventsPromise,
    effectiveSheetUrl,
  };
}

