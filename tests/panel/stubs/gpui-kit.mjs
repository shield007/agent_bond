// Elements that record what the panel builds: their id, children, tooltip and click handler. Style
// calls are accepted and ignored.
export class View {}

export function element(kind) {
  const el = { kind, id: undefined, kids: [], click: undefined, tooltip: undefined, hover: undefined };

  const proxy = new Proxy(el, {
    get(target, prop) {
      if (prop === "el") return target;

      return (...args) => {
        switch (prop) {
          case "id": target.id = args[0]; break;
          case "child": target.kids.push(args[0]); break;
          case "children": target.kids.push(...args[0]); break;
          case "on_click": target.click = args[0]; break;
          case "tooltip": target.tooltip = args[0]; break;
          case "on_hover": target.hover = args[0]; break;
          case "when": return args[0] ? args[1](proxy) : proxy;
        }

        return proxy;
      };
    },
  });

  return proxy;
}

export const div = () => element("div");
