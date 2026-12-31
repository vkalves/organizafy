import { createElement, lazy } from "react";
import { LoadAgain, type LoadPage } from "@/components/common/LoadAgain";

/** What Chrome, Firefox and Safari say about a file that could not be loaded, and Vite about the styles of a page. */
const MISSING_FILE = /dynamically imported module|importing a module script failed|unable to preload css/i;

/** A page that is only loaded when it is opened. When its file is not there, the app loads it again by itself. */
export function lazyPage(load: LoadPage) {
  return lazy(() => load().catch((error: unknown) => {
    if (!(error instanceof Error && MISSING_FILE.test(error.message))) throw error;
    return { default: () => createElement(LoadAgain, { load, error }) };
  }));
}
