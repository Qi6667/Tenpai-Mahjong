export async function api(path: string, token: string | null, body?: unknown) {
  const response = await fetch(`/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({ error: '服务暂时无法响应，请稍后重试。' }));
  if (!response.ok)
    throw Object.assign(
      new Error(
        typeof data.error === 'string'
          ? data.error
          : (data.error?.message ?? data.message ?? '操作未成功，请重试。'),
      ),
      { status: response.status },
    );
  return data;
}
