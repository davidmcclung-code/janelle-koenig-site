export default {
  async fetch(request, env) {
    const asset = await env.ASSETS.fetch(request);
    const { pathname } = new URL(request.url);

    if (asset.status !== 200 || !pathname.startsWith('/video/') || !pathname.endsWith('.mp4')) {
      return asset;
    }

    const headers = new Headers(asset.headers);
    headers.set('Accept-Ranges', 'bytes');
    const fullResponse = () => new Response(asset.body, { status: asset.status, headers });

    const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get('Range') ?? '');
    const ifRange = request.headers.get('If-Range');
    if (request.method !== 'GET' || !range || (!range[1] && !range[2])) {
      return fullResponse();
    }
    if (ifRange && ifRange !== headers.get('ETag') && ifRange !== headers.get('Last-Modified')) {
      return fullResponse();
    }

    // Cloudflare Static Assets can return the whole MP4 for a range request.
    const bytes = new Uint8Array(await asset.arrayBuffer());
    const size = bytes.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;

    if (start > end || start >= size) {
      headers.set('Content-Range', `bytes */${size}`);
      headers.delete('Content-Length');
      return new Response(null, { status: 416, headers });
    }

    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(bytes.subarray(start, end + 1), { status: 206, headers });
  },
};
