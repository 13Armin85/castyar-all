/* Browser-only API client. Authentication, validation and storage live in Go. */
window.CastyarAPI = (() => {
  class APIError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }
  async function request(path, { method = 'GET', body, timeout = 90000 } = {}) {
    const headers = { 'X-Requested-With': 'Castyar' };
    const multipart = body instanceof FormData;
    if (body !== undefined && !multipart) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetch('/api/v1' + path, {
        method, headers, credentials: 'same-origin', cache: 'no-store',
        signal: AbortSignal.timeout(timeout),
        body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
      });
    } catch {
      throw new APIError('ارتباط با سرور برقرار نشد؛ دوباره تلاش کنید.', 0);
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('castyar:unauthorized'));
      throw new APIError(result.error || 'انجام درخواست ممکن نشد.', response.status);
    }
    return result;
  }
  function upload(file, kind, currentAvatar = '') {
    const body = new FormData(); body.append('file', file, file.name || 'avatar.jpg');
    const revision = currentAvatar.startsWith('/api/v1/avatar/') ? currentAvatar.slice('/api/v1/avatar/'.length) : '';
    return request(kind === 'avatar' ? '/avatar?expected=' + encodeURIComponent(revision) : '/media?kind=' + encodeURIComponent(kind), { method: 'POST', body });
  }
  const serialize = value => JSON.parse(JSON.stringify(value, (_, item) => item instanceof Set ? [...item] : item));
  return { request, upload, serialize, APIError };
})();
