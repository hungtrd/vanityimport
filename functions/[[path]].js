import manifest from "../vanity.json";
import { routeRequest } from "./_lib/router.js";

export function onRequestGet(context) {
  return routeRequest(context.request, manifest);
}

export async function onRequestHead(context) {
  const resp = await routeRequest(context.request, manifest);
  return new Response(null, { status: resp.status, headers: resp.headers });
}
