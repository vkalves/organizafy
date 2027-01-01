/// <reference types="vite/client" />

/** The address of a file that is published compressed. See vite.gzipped.ts. */
declare module "*?gzipped" {
  const url: string;
  export default url;
}
