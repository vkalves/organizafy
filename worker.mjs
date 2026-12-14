async function fetchAsset(env, request, targetPath) {
  const targetUrl = new URL(targetPath, request.url);
  return env.ASSETS.fetch(
    new Request(targetUrl.toString(), {
      method: request.method === "HEAD" ? "HEAD" : "GET",
      headers: request.headers,
    }),
  );
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const assetResponse = await env.ASSETS.fetch(request);

    if (
      assetResponse.status === 404 &&
      !pathname.startsWith("/api/") &&
      !/\.[a-z0-9]+$/i.test(pathname)
    ) {
      return fetchAsset(env, request, "/index.html");
    }

    return assetResponse;
  },
};
