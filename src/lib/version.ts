declare const __APP_VERSION__: string;

/** Application version, injected at build time from package.json (single source of truth). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';
