// First part of the address of every page that needs a customer sign-in. proxy.ts sends signed-out visitors
// of these to the login page; any other unknown address gets the "page not found" page.
// tests/appPages.test.ts fails when a page is missing here.
export const APP_PAGES = [
  "appointments", "automations", "billing", "broadcasts", "contacts", "dashboard", "go", "inbox",
  "pipeline", "reports", "settings", "tasks", "templates", "welcome",
];

export const isAppPage = (pathname: string) => APP_PAGES.includes(pathname.split("/")[1] ?? "");
