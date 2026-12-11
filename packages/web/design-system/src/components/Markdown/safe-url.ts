/** The schemes a link may use; anything else (javascript:, data:, a relative path) is dropped. */
const SAFE_URL = /^(?:https?:|mailto:)/i;

/** A link's or an image's address when it is safe to follow; '' otherwise. */
export function safeUrl(url: string): string {
    return SAFE_URL.test(url.trim()) ? url.trim() : '';
}
