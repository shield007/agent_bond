import { element } from "./gpui-kit.mjs";

export const v_flex = () => element("v_flex");
export const h_flex = () => element("h_flex");

// A Markdown view records its source as its only child.
export const TextView = {
  markdown: (id, markdown) => element("markdown").id(id).child(markdown),
};
