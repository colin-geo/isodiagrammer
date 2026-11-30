/**
 * Share links (PLAN.md §9.2): the YAML, deflated and base64url-encoded, in the URL fragment.
 * No backend: the fragment never leaves the browser, and opening the link loads the diagram.
 *
 *   https://…/#v1=<base64url(deflate(utf8 yaml))>&name=<file name>
 */
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";

/** Links longer than this may be cut off by chat apps, email clients or some browsers. */
export const LONG_LINK = 8000;

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** The fragment (without `#`) that encodes a document. */
export function encodeShare(text: string, name?: string): string {
  const data = toBase64Url(deflateSync(strToU8(text), { level: 9 }));
  return name ? `v1=${data}&name=${encodeURIComponent(name)}` : `v1=${data}`;
}

/** A shared document from a URL fragment (with or without `#`); undefined if there isn't one. */
export function decodeShare(hash: string): { text: string; name: string | undefined } | undefined {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const data = params.get("v1");
  if (!data) return undefined;
  try {
    const text = strFromU8(inflateSync(fromBase64Url(data)));
    return { text, name: params.get("name") ?? undefined };
  } catch {
    return undefined;
  }
}

/** A full share URL for the current page. */
export function shareUrl(text: string, name: string | undefined, location: Location | URL): string {
  const url = new URL(location.href);
  url.hash = encodeShare(text, name);
  return url.toString();
}
