// node --import ./tests/panel/register.mjs: the panel's Herdr modules resolve to the stubs.
import { register } from "node:module";

register("./hooks.mjs", import.meta.url);
