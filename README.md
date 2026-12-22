# vanityimport

A lightweight Go CLI and Cloudflare Pages / GitHub Pages setup to serve **Go vanity imports** (e.g. `go.hung.rocks/lazytodo`, `go.hung.rocks/x/...`) and **CLI install scripts** (e.g. `tools.hung.rocks/lazytodo/install.sh`) from a single `vanity.json` manifest.

## Features

- **`vanityimport build`**: validates `vanity.json` and generates static `<suffix>/index.html`, `index.html`, `CNAME`, and optional `404.html` (`catch_all: true`) for GitHub Pages.
- **`vanityimport html`**: generates a single vanity page for ad-hoc testing.
- **`vanityimport rewrite`**: rewrites Go imports (with exact path-boundary matching) and the `module` line in `go.mod`.
- **Cloudflare Pages Functions (`functions/[[path]].js`)**: dynamically serves every module root **and any nested subpackage** (e.g. `go.hung.rocks/x/http`) straight from `vanity.json`, plus proxies `install.sh` scripts on `tools_domain` (`tools.hung.rocks/<suffix>/install.sh`).

## Manifest (`vanity.json`)

```json
{
  "domain": "go.hung.rocks",
  "tools_domain": "tools.hung.rocks",
  "packages": [
    {
      "suffix": "x",
      "repo": "github.com/hungtrd/gopkg",
      "branch": "master",
      "catch_all": true
    },
    {
      "suffix": "lazytodo",
      "repo": "github.com/hungtrd/lazytodo",
      "branch": "master",
      "install_script": "install.sh"
    }
  ]
}
```

- `domain`: Go vanity domain (e.g. `go.hung.rocks`).
- `tools_domain`: optional domain serving raw install scripts (e.g. `tools.hung.rocks`).
- `suffix`: path segment under `domain` (e.g. `lazytodo` -> `go.hung.rocks/lazytodo`).
- `repo`: backing VCS repository (e.g. `github.com/hungtrd/lazytodo`).
- `branch`: default git branch for `go-source` links and raw script URLs (default: `master`).
- `catch_all`: emit `404.html` for GitHub Pages static fallback (at most one package).
- `install_script`: relative script path inside `repo` (e.g. `install.sh`), served at `https://<tools_domain>/<suffix>/<install_script>`.

## Deploy on Cloudflare Pages (recommended, works with external DNS like Spaceship)

Cloudflare Pages supports custom **subdomains** via standard `CNAME` records without changing your root domain's nameservers:

1. In Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → select `hungtrd/vanityimport`.
2. Build settings:
   - **Production branch**: `master`
   - **Build command**: *(leave empty)*
   - **Build output directory**: `cloudflare`
3. Deploy. Cloudflare automatically picks up `functions/[[path]].js` and bundles `vanity.json`.
4. Under **Custom domains**, add:
   - `go.hung.rocks`
   - `tools.hung.rocks`
5. In **Spaceship DNS**, add two `CNAME` records pointing to `<your-project>.pages.dev`:
   - `CNAME` `go` → `<your-project>.pages.dev`
   - `CNAME` `tools` → `<your-project>.pages.dev`

Verify once DNS propagates:

```bash
curl -s "https://go.hung.rocks/lazytodo?go-get=1"
curl -s "https://go.hung.rocks/x/http?go-get=1"
curl -fsSL "https://tools.hung.rocks/lazytodo/install.sh" | head
```

## Deploy on GitHub Pages (static fallback)

`.github/workflows/pages.yml` runs `go test -count=1 -race ./...`, builds static HTML + `CNAME` + `404.html` via `go run . build`, and deploys to `gh-pages`.

## CLI usage

```bash
# Build static site from vanity.json
go run . build --config vanity.json --out public

# Generate a single vanity page
go run . html --domain go.example.com --repo github.com/user/project --branch main --out ./site

# Rewrite imports and go.mod module path
go run . rewrite --old github.com/user/project --new go.example.com/project --dir .
```

## Testing

```bash
go test -count=1 -race ./...
node --test functions/_lib/router.test.mjs
```

## License

MIT
