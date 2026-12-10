const baseUrl = (process.env.EXPO_PUBLIC_API_URL || 'https://sabeb.stei.fun/api').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function request(path, { token, method = 'GET', body, query, signal, base = baseUrl, timeoutMs = 45000 } = {}) {
  const search = Object.entries(query || {})
    .filter(([, value]) => value != null)
    .map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value))
    .join('&');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  if (signal?.aborted) abort();
  const timeout = setTimeout(abort, timeoutMs);

  try {
    const response = await fetch(base + path + (search ? '?' + search : ''), {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new ApiError(data?.message || 'Layanan sedang tidak tersedia. Coba lagi.', response.status);
    }
    if (!data) throw new ApiError('Layanan mengirim respons yang tidak dapat dibaca.', response.status);
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      controller.signal.aborted ? 'Permintaan dibatalkan atau terlalu lama.' : 'Tidak dapat terhubung ke Delight Travel.',
      0,
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
