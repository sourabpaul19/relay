// "Load older" in the inbox: the browser asks for a longer list (?limit=400, 600…) rather than the
// next page, because the list reloads on every live event and chats move around in it.

export const CHAT_PAGE = 200;
export const MESSAGE_PAGE = 300;
/** Upper bound for one request; search and filters reach anything beyond it. */
export const MAX_ROWS = 10_000;

export function pageLimit(param: string | null, page: number) {
  const n = Math.floor(Number(param));
  return Number.isFinite(n) && n > page ? Math.min(n, MAX_ROWS) : page;
}
