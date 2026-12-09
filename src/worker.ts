const PREVIEW_COOKIE_NAME = 'jk_preview_auth';
const PREVIEW_TOKEN_CONTEXT = 'jk-preview-v1';
const PREVIEW_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days
const MAX_BOOKING_BODY_BYTES = 16_384;

interface SendEmailBinding {
  send(message: {
    to: string | string[];
    from: { email: string; name?: string };
    replyTo?: { email: string; name?: string };
    subject: string;
    html?: string;
    text?: string;
  }): Promise<{ messageId: string }>;
}

type WorkerEnv = Omit<Env, 'PREVIEW_DISABLED' | 'BOOKING_TO_EMAIL'> & {
  PREVIEW_DISABLED?: string;
  BOOKING_TO_EMAIL?: string;
  PREVIEW_PASSWORD?: string;
  BOOKING_FROM_EMAIL?: string;
  EMAIL?: SendEmailBinding;
};

interface BookingPayload {
  name?: unknown;
  email?: unknown;
  organisation?: unknown;
  type?: unknown;
  date?: unknown;
  location?: unknown;
  message?: unknown;
  website?: unknown; // honeypot
}

const BOOKING_TYPE_LABELS: Record<string, string> = {
  mc: 'Professional MC',
  panel: 'Panel Host / Facilitator',
  comedy: 'Stand-up Comedy',
  brand: 'Brand Partnership / Ambassador',
  other: 'Other / Custom',
};

const LEGACY_REDIRECTS: Record<string, string> = {
  '/homepage-1': '/',
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizeString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function isSafeRelativePath(path: string): boolean {
  return (
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.includes('\\') &&
    !/[\r\n\0]/.test(path)
  );
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) cookies[key] = val;
  }
  return cookies;
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(hashA, hashB);
}

async function createPreviewSessionToken(secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(PREVIEW_TOKEN_CONTEXT),
  );
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function isPreviewAuthenticated(request: Request, passwordSecret: string): Promise<boolean> {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const providedToken = cookies[PREVIEW_COOKIE_NAME];
  if (!providedToken) return false;
  const expectedToken = await createPreviewSessionToken(passwordSecret);
  return constantTimeEqual(providedToken, expectedToken);
}

function renderPasswordGateHtml(options: {
  redirectPath: string;
  errorMessage?: string;
  unconfigured?: boolean;
}): Response {
  const { redirectPath, errorMessage, unconfigured = false } = options;
  const status = unconfigured ? 503 : 401;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Preview Access — Janelle Koenig</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #fbf8f4;
      --surface: #ffffff;
      --ink: #121212;
      --muted: #666666;
      --primary: #9e1b32;
      --primary-hover: #831427;
      --border: #e6dfd5;
      --border-input: #8f8579;
      --error: #b71c1c;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 1.5rem;
      background: var(--bg);
      color: var(--ink);
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.5;
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 2rem;
    }
    .eyebrow {
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--primary);
      margin-bottom: 0.5rem;
    }
    h1 {
      font-size: 1.75rem;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.15;
      margin-bottom: 0.75rem;
    }
    p {
      font-size: 0.95rem;
      color: var(--muted);
      margin-bottom: 1.5rem;
    }
    label {
      display: block;
      font-size: 0.8125rem;
      font-weight: 700;
      margin-bottom: 0.4rem;
    }
    input[type="password"] {
      width: 100%;
      padding: 0.75rem 0.9rem;
      font-size: 1rem;
      border: 1px solid var(--border-input);
      border-radius: 3px;
      background: var(--surface);
      color: var(--ink);
      margin-bottom: 1rem;
    }
    input[type="password"]:focus-visible {
      outline: 2.5px solid var(--primary);
      outline-offset: 1px;
      border-color: var(--primary);
    }
    button {
      width: 100%;
      min-height: 44px;
      padding: 0.85rem 1.25rem;
      border: none;
      border-radius: 3px;
      background: var(--primary);
      color: #ffffff;
      font-size: 0.875rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      cursor: pointer;
    }
    button:hover { background: var(--primary-hover); }
    button:focus-visible {
      outline: 2.5px solid var(--primary);
      outline-offset: 2px;
    }
    .error {
      margin-top: 0.85rem;
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--error);
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="eyebrow">Janelle Koenig · Site Preview</div>
    <h1>${unconfigured ? 'Preview locked' : 'Enter preview password'}</h1>
    <p>${
      unconfigured
        ? 'This preview is protected, and the preview password secret has not been configured on the Worker yet.'
        : 'Please enter the preview password to view the staging site and test the booking form.'
    }</p>
    ${
      unconfigured
        ? ''
        : `<form method="post" action="/preview-auth">
      <input type="hidden" name="redirect" value="${escapeHtml(redirectPath)}" />
      <label for="preview-password">Password</label>
      <input id="preview-password" name="password" type="password" autocomplete="current-password" required autofocus />
      <button type="submit">View Preview</button>
      ${errorMessage ? `<p class="error" role="alert">${escapeHtml(errorMessage)}</p>` : ''}
    </form>`
    }
  </main>
</body>
</html>`;

  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

async function handlePreviewAuthPost(request: Request, env: WorkerEnv): Promise<Response> {
  if (!env.PREVIEW_PASSWORD) {
    return renderPasswordGateHtml({ redirectPath: '/', unconfigured: true });
  }

  const formData = await request.formData();
  const submittedPassword = typeof formData.get('password') === 'string' ? (formData.get('password') as string) : '';
  const rawRedirect = typeof formData.get('redirect') === 'string' ? (formData.get('redirect') as string) : '/';
  const redirectPath = isSafeRelativePath(rawRedirect) ? rawRedirect : '/';

  const isMatch = submittedPassword.length > 0 && (await constantTimeEqual(submittedPassword, env.PREVIEW_PASSWORD));
  if (!isMatch) {
    console.log(JSON.stringify({ event: 'preview_auth_failed', path: redirectPath }));
    return renderPasswordGateHtml({
      redirectPath,
      errorMessage: 'Incorrect password. Please try again.',
    });
  }

  const token = await createPreviewSessionToken(env.PREVIEW_PASSWORD);
  const url = new URL(request.url);
  const cookieParts = [
    `${PREVIEW_COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${PREVIEW_COOKIE_MAX_AGE}`,
  ];
  if (url.protocol === 'https:') {
    cookieParts.push('Secure');
  }

  return new Response(null, {
    status: 303,
    headers: {
      Location: redirectPath,
      'Set-Cookie': cookieParts.join('; '),
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

async function handleBookingRequest(request: Request, env: WorkerEnv): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json(
      { ok: false, error: 'Method not allowed.' },
      { status: 405, headers: { Allow: 'POST' } },
    );
  }

  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BOOKING_BODY_BYTES) {
      return Response.json({ ok: false, error: 'Request payload too large.' }, { status: 413 });
    }
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return Response.json({ ok: false, error: 'Unable to read request body.' }, { status: 400 });
  }

  if (new TextEncoder().encode(rawBody).byteLength > MAX_BOOKING_BODY_BYTES) {
    return Response.json({ ok: false, error: 'Request payload too large.' }, { status: 413 });
  }

  let payload: BookingPayload;
  try {
    payload = JSON.parse(rawBody) as BookingPayload;
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  // Honeypot check: bots filling hidden "website" field get a quiet 200 without triggering email delivery.
  const honeypot = normalizeString(payload.website, 200);
  if (honeypot.length > 0) {
    console.log(JSON.stringify({ event: 'booking_honeypot_blocked' }));
    return Response.json({
      ok: true,
      sent: false,
      preview: true,
      message: 'Thank you for your enquiry.',
    });
  }

  const name = normalizeString(payload.name, 100);
  const email = normalizeString(payload.email, 120);
  const organisation = normalizeString(payload.organisation, 120);
  const rawType = normalizeString(payload.type, 32);
  const bookingType = BOOKING_TYPE_LABELS[rawType] ?? 'General Enquiry';
  const date = normalizeString(payload.date, 40);
  const location = normalizeString(payload.location, 100);
  const message = normalizeString(payload.message, 2500);

  const fieldErrors: Record<string, string> = {};
  if (!name) fieldErrors.name = 'Please enter your name.';
  if (!email || !EMAIL_PATTERN.test(email)) fieldErrors.email = 'Please enter a valid email address.';
  if (!message) fieldErrors.message = 'Please share a few details about your event.';

  if (Object.keys(fieldErrors).length > 0) {
    return Response.json(
      { ok: false, error: 'Please check the highlighted fields.', fieldErrors },
      { status: 400 },
    );
  }

  const recipientEmail = env.BOOKING_TO_EMAIL || 'janellekoenig1@gmail.com';
  const fromEmail = env.BOOKING_FROM_EMAIL;

  if (env.EMAIL && fromEmail) {
    const textLines = [
      `New booking enquiry from ${name}`,
      '',
      `Name: ${name}`,
      `Email: ${email}`,
      `Organisation: ${organisation || 'Not provided'}`,
      `Booking Type: ${bookingType}`,
      `Event Date: ${date || 'Not provided'}`,
      `Location / City: ${location || 'Not provided'}`,
      '',
      'Event Details & Brief:',
      message,
    ];

    const html = `
      <h2>New Booking Enquiry</h2>
      <table cellpadding="6" cellspacing="0" style="border-collapse:collapse;font-family:sans-serif;font-size:14px;">
        <tr><td><strong>Name</strong></td><td>${escapeHtml(name)}</td></tr>
        <tr><td><strong>Email</strong></td><td>${escapeHtml(email)}</td></tr>
        <tr><td><strong>Organisation</strong></td><td>${escapeHtml(organisation || 'Not provided')}</td></tr>
        <tr><td><strong>Booking Type</strong></td><td>${escapeHtml(bookingType)}</td></tr>
        <tr><td><strong>Event Date</strong></td><td>${escapeHtml(date || 'Not provided')}</td></tr>
        <tr><td><strong>Location / City</strong></td><td>${escapeHtml(location || 'Not provided')}</td></tr>
      </table>
      <h3>Event Details &amp; Brief</h3>
      <p style="white-space:pre-wrap;font-family:sans-serif;font-size:14px;">${escapeHtml(message)}</p>
    `;

    try {
      const result = await env.EMAIL.send({
        to: recipientEmail,
        from: { email: fromEmail, name: 'Janelle Koenig Website' },
        replyTo: { email, name },
        subject: `Booking enquiry: ${bookingType} — ${name}`,
        html,
        text: textLines.join('\n'),
      });

      console.log(
        JSON.stringify({
          event: 'booking_email_sent',
          bookingType,
          messageId: result.messageId,
        }),
      );

      return Response.json({
        ok: true,
        sent: true,
        message: 'Thanks! Your enquiry has been sent to Janelle.',
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'booking_email_failed',
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return Response.json(
        {
          ok: false,
          error: 'Sorry, there was a problem sending your enquiry. Please try again shortly.',
        },
        { status: 502 },
      );
    }
  }

  console.log(
    JSON.stringify({
      event: 'booking_preview_received',
      bookingType,
      hasOrganisation: Boolean(organisation),
      date: date || null,
      location: location || null,
      recipientEmail,
    }),
  );

  return Response.json({
    ok: true,
    sent: false,
    preview: true,
    message:
      'Enquiry validated in preview mode — email delivery is not connected until Janelle’s live domain is added to Cloudflare. Your enquiry has not been emailed yet.',
  });
}

const CANONICAL_HOST = 'janellekoenig.com.au';
const REDIRECTABLE_HOSTS = new Set([CANONICAL_HOST, `www.${CANONICAL_HOST}`]);

function applySecurityHeaders(headers: Headers, isHttps: boolean): void {
  if (isHttps) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    try {
      const url = new URL(request.url);
      const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
      const effectiveProto = forwardedProto || url.protocol.replace(':', '').toLowerCase();

      if (REDIRECTABLE_HOSTS.has(url.hostname.toLowerCase())) {
        const needsHttps = effectiveProto === 'http';
        const needsApex = url.hostname.toLowerCase() !== CANONICAL_HOST;
        if (needsHttps || needsApex) {
          const target = new URL(request.url);
          target.protocol = 'https:';
          target.hostname = CANONICAL_HOST;
          return Response.redirect(target.toString(), 301);
        }
      }

      const previewProtected = env.PREVIEW_DISABLED !== 'true';

      if (previewProtected) {
        if (url.pathname === '/preview-auth') {
          if (request.method === 'POST') {
            return handlePreviewAuthPost(request, env);
          }
          return Response.redirect(new URL('/', url.origin).toString(), 302);
        }

        if (!env.PREVIEW_PASSWORD) {
          if (url.pathname.startsWith('/api/')) {
            return Response.json(
              { ok: false, error: 'Preview password is not configured yet.' },
              { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
            );
          }
          return renderPasswordGateHtml({ redirectPath: `${url.pathname}${url.search}`, unconfigured: true });
        }

        const authed = await isPreviewAuthenticated(request, env.PREVIEW_PASSWORD);
        if (!authed) {
          if (url.pathname.startsWith('/api/')) {
            return Response.json(
              { ok: false, error: 'Preview authentication required.' },
              { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
            );
          }
          if (request.method === 'GET' || request.method === 'HEAD') {
            return renderPasswordGateHtml({ redirectPath: `${url.pathname}${url.search}` });
          }
          return new Response('Unauthorized', { status: 401 });
        }
      }

      if (url.pathname === '/api/booking') {
        return handleBookingRequest(request, env);
      }

      if (url.pathname.startsWith('/api/')) {
        return Response.json({ ok: false, error: 'Not found.' }, { status: 404 });
      }

      if (request.method === 'GET' || request.method === 'HEAD') {
        const normalizedPath = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '').toLowerCase() : url.pathname;
        const redirectTarget = LEGACY_REDIRECTS[normalizedPath];
        if (redirectTarget) {
          return Response.redirect(new URL(`${redirectTarget}${url.search}`, url.origin).toString(), 301);
        }
      }

      const assetResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(assetResponse.headers);
      applySecurityHeaders(headers, effectiveProto === 'https');
      if (previewProtected) {
        headers.set('X-Robots-Tag', 'noindex, nofollow');
      }
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'worker_unhandled_error',
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return Response.json({ ok: false, error: 'Internal server error' }, { status: 500 });
    }
  },
} satisfies ExportedHandler<WorkerEnv>;
