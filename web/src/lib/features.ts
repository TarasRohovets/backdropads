/**
 * "Analyze an ad" is not implemented yet: the API only has a placeholder that never looks at the ad.
 * It stays hidden (menu, buttons, pages, API routes) until a real, model-backed analysis replaces it.
 * To bring it back: set this to true and map the roast endpoints again in api/Program.cs.
 * (Analyze image, /image-analysis, is a different, working feature.)
 */
export const ANALYZE_ENABLED = false;

/**
 * Templates and the ready-made ad styles (starter flows) are on. Explore ads (other brands' real ads) is not part of
 * this edition: no menu entry, no dashboard shortcut, and its deep links are ignored.
 */
export const TEMPLATES_ENABLED = true;
export const EXPLORE_ENABLED = false;
