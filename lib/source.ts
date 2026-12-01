import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The one directory a component page is allowed to read from.
 *
 * It is spelled out as a literal rather than assembled from the caller's
 * argument on purpose: the bundler traces filesystem access statically, and a
 * path it cannot see the shape of makes it include the entire project — the
 * whole `public` folder and all — in the server output.
 */
const LIBRARY_DIR = path.join(process.cwd(), "components", "library");

/**
 * Read one of a library component's own source files as text.
 *
 * Every component lives in its own folder, components/library/<slug>/, with
 * all of its files side by side. The component pages show their source this
 * way rather than keeping a second copy of the code in a string, so the
 * snippet on the page cannot drift from the component running above it. Every
 * one of those pages is prerendered, so this runs during `next build` and
 * never on a request.
 */
export async function readLibrarySource(slug: string, file: string): Promise<string> {
  if (!/^[a-z0-9-]+$/.test(slug) || !/^[\w.-]+\.(tsx|ts|css)$/.test(file) || file.includes("..")) {
    throw new Error(`readLibrarySource: not a library source file: ${slug}/${file}`);
  }
  return readFile(path.join(LIBRARY_DIR, slug, file), "utf8");
}

/** The one directory a block page is allowed to read from, spelled out for the same reason. */
const BLOCKS_DIR = path.join(process.cwd(), "components", "blocks", "demo");

/** Read one of Blocx's block source files as text, during the build. */
export async function readBlockSource(file: string): Promise<string> {
  if (!/^[\w.-]+\.(tsx|ts|css)$/.test(file) || file.includes("..")) {
    throw new Error(`readBlockSource: not a block source file: ${file}`);
  }
  return readFile(path.join(BLOCKS_DIR, file), "utf8");
}
