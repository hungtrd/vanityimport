const DEFAULT_BRANCH = "master";

export function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeDomain(raw) {
  return String(raw || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
}

function normalizeRepo(raw) {
  return String(raw || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "");
}

function normalizeSuffix(raw) {
  return String(raw || "")
    .trim()
    .replace(/^\/+|\/+$/g, "");
}

export function findPackage(packages, reqPath) {
  let best = null;
  for (const pkg of packages || []) {
    const suffix = normalizeSuffix(pkg.suffix);
    if (!suffix) continue;
    if (reqPath === suffix || reqPath.startsWith(`${suffix}/`)) {
      if (!best || suffix.length > best.suffix.length) {
        best = {
          suffix,
          repo: normalizeRepo(pkg.repo),
          branch: (pkg.branch || DEFAULT_BRANCH).trim() || DEFAULT_BRANCH,
          installScript: String(pkg.install_script || "").trim().replace(/^\/+/, ""),
        };
      }
    }
  }
  return best;
}

function rawGithubUrl(repo, branch, scriptPath) {
  const parts = repo.split("/");
  if (parts.length !== 3 || parts[0].toLowerCase() !== "github.com") {
    return null;
  }
  const [, owner, name] = parts;
  return `https://raw.githubusercontent.com/${owner}/${name}/${branch}/${scriptPath}`;
}

function renderVanityIndex(domain, packages) {
  const items = (packages || [])
    .map((p) => {
      const suffix = escapeHtml(normalizeSuffix(p.suffix));
      const repo = escapeHtml(normalizeRepo(p.repo));
      return `    <li><a href="/${suffix}"><code>${escapeHtml(domain)}/${suffix}</code></a> &rarr; <a href="https://${repo}"><code>${repo}</code></a></li>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en"><head>
  <meta charset="utf-8"/>
  <title>Go packages — ${escapeHtml(domain)}</title>
  <style>body{font-family:system-ui,sans-serif;max-width:720px;margin:auto;padding:2rem;line-height:1.6}h1{font-size:1.6rem}code{background:#f4f4f5;padding:0.15rem 0.35rem;border-radius:4px}</style>
</head><body>
  <h1>Go packages hosted at <code>${escapeHtml(domain)}</code></h1>
  <ul>
${items}
  </ul>
  <p>Powered by <a href="https://github.com/hungtrd/vanityimport"><code>vanityimport</code></a>.</p>
</body></html>
`;
}

function renderToolsIndex(toolsDomain, packages) {
  const items = (packages || [])
    .filter((p) => p.install_script)
    .map((p) => {
      const suffix = escapeHtml(normalizeSuffix(p.suffix));
      const script = escapeHtml(String(p.install_script).replace(/^\/+/, ""));
      const cmd = `curl -fsSL https://${escapeHtml(toolsDomain)}/${suffix}/${script} | sh`;
      return `    <li><strong>${suffix}</strong>: <code>${cmd}</code></li>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en"><head>
  <meta charset="utf-8"/>
  <title>Tools — ${escapeHtml(toolsDomain)}</title>
  <style>body{font-family:system-ui,sans-serif;max-width:760px;margin:auto;padding:2rem;line-height:1.6}h1{font-size:1.6rem}code{background:#f4f4f5;padding:0.2rem 0.4rem;border-radius:4px}</style>
</head><body>
  <h1>CLI installers at <code>${escapeHtml(toolsDomain)}</code></h1>
  <ul>
${items}
  </ul>
</body></html>
`;
}

function renderPackagePage(domain, pkg, fullPath, isGoGet) {
  const d = escapeHtml(domain);
  const s = escapeHtml(pkg.suffix);
  const r = escapeHtml(pkg.repo);
  const b = escapeHtml(pkg.branch);
  const docUrl = escapeHtml(`https://pkg.go.dev/${domain}/${fullPath}`);
  const refresh = isGoGet ? "" : `\n  <meta http-equiv="refresh" content="0; url=${docUrl}">`;

  return `<!DOCTYPE html>
<html lang="en"><head>
  <meta charset="utf-8"/>
  <meta name="go-import" content="${d}/${s} git https://${r}">
  <meta name="go-source" content="${d}/${s} https://${r} https://${r}/tree/${b}{/dir} https://${r}/blob/${b}{/dir}/{file}#L{line}">${refresh}
</head><body>
  Redirecting to <a href="${docUrl}">${docUrl}</a>&hellip;
</body></html>
`;
}

export async function routeRequest(request, manifest, fetchImpl = fetch) {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const reqPath = url.pathname.replace(/^\/+|\/+$/g, "");
  const domain = normalizeDomain(manifest.domain);
  const toolsDomain = normalizeDomain(manifest.tools_domain);

  // Serve installer scripts on tools_domain (e.g. tools.hung.rocks/lazytodo/install.sh).
  if (toolsDomain && host === toolsDomain) {
    if (reqPath === "") {
      return new Response(renderToolsIndex(toolsDomain, manifest.packages), {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    const pkg = findPackage(manifest.packages, reqPath);
    if (
      pkg &&
      pkg.installScript &&
      (reqPath === pkg.suffix || reqPath === `${pkg.suffix}/${pkg.installScript}`)
    ) {
      const upstream = rawGithubUrl(pkg.repo, pkg.branch, pkg.installScript);
      if (!upstream) {
        return new Response("Unsupported repository host for install script\n", { status: 400 });
      }
      const resp = await fetchImpl(upstream, {
        cf: { cacheTtl: 300, cacheEverything: true },
      });
      if (!resp.ok) {
        return new Response("Failed to fetch install script\n", { status: resp.status === 404 ? 404 : 502 });
      }
      const body = await resp.text();
      return new Response(body, {
        status: 200,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "public, max-age=300",
          "x-content-type-options": "nosniff",
        },
      });
    }
    return new Response("Installer not found\n", { status: 404 });
  }

  // Go vanity import domain (go.hung.rocks, *.pages.dev, or local dev).
  if (reqPath === "") {
    return new Response(renderVanityIndex(domain, manifest.packages), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  const pkg = findPackage(manifest.packages, reqPath);
  if (!pkg) {
    return new Response("Package not found\n", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const isGoGet = url.searchParams.get("go-get") === "1";
  return new Response(renderPackagePage(domain, pkg, reqPath, isGoGet), {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
