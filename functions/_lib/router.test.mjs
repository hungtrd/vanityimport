import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { routeRequest } from "./router.js";

const manifest = JSON.parse(
  readFileSync(new URL("../../vanity.json", import.meta.url), "utf8"),
);

test("serves root index on go.hung.rocks", async () => {
  const res = await routeRequest(new Request("https://go.hung.rocks/"), manifest);
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /go\.hung\.rocks\/lazytodo/);
  assert.match(body, /go\.hung\.rocks\/x/);
});

test("resolves module root and nested subpackages dynamically", async () => {
  const r1 = await routeRequest(
    new Request("https://go.hung.rocks/lazytodo?go-get=1"),
    manifest,
  );
  assert.equal(r1.status, 200);
  const b1 = await r1.text();
  assert.match(
    b1,
    /<meta name="go-import" content="go\.hung\.rocks\/lazytodo git https:\/\/github\.com\/hungtrd\/lazytodo">/,
  );
  assert.doesNotMatch(b1, /http-equiv="refresh"/);

  const r2 = await routeRequest(
    new Request("https://go.hung.rocks/x/http/middleware?go-get=1"),
    manifest,
  );
  assert.equal(r2.status, 200);
  const b2 = await r2.text();
  assert.match(
    b2,
    /<meta name="go-import" content="go\.hung\.rocks\/x git https:\/\/github\.com\/hungtrd\/gopkg">/,
  );
});

test("browser visit includes pkg.go.dev redirect to exact subpackage", async () => {
  const res = await routeRequest(
    new Request("https://go.hung.rocks/x/log"),
    manifest,
  );
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /url=https:\/\/pkg\.go\.dev\/go\.hung\.rocks\/x\/log/);
});

test("returns 404 for unknown package", async () => {
  const res = await routeRequest(
    new Request("https://go.hung.rocks/unknown?go-get=1"),
    manifest,
  );
  assert.equal(res.status, 404);
});

test("serves install.sh on tools.hung.rocks", async () => {
  let fetchedUrl = "";
  const mockFetch = async (u) => {
    fetchedUrl = u;
    return new Response("#!/bin/sh\necho ok\n", { status: 200 });
  };

  const res = await routeRequest(
    new Request("https://tools.hung.rocks/lazytodo/install.sh"),
    manifest,
    mockFetch,
  );
  assert.equal(res.status, 200);
  assert.equal(
    fetchedUrl,
    "https://raw.githubusercontent.com/hungtrd/lazytodo/master/install.sh",
  );
  assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(await res.text(), "#!/bin/sh\necho ok\n");
});

test("returns 404 on tools.hung.rocks for package without install_script", async () => {
  const res = await routeRequest(
    new Request("https://tools.hung.rocks/stickhero/install.sh"),
    manifest,
  );
  assert.equal(res.status, 404);
});
