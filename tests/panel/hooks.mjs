const stubs = new Set(["gpui-kit", "gpui-base", "herdr"]);

export async function resolve(specifier, context, next) {
  if (stubs.has(specifier)) {
    return { url: new URL(`./stubs/${specifier}.mjs`, import.meta.url).href, shortCircuit: true };
  }

  return next(specifier, context);
}

// The mod folder has no package.json, which Herdr does not need, so say its main.js is a module.
export async function load(url, context, next) {
  return next(url, url.endsWith("/mods/bond/main.js") ? { ...context, format: "module" } : context);
}
