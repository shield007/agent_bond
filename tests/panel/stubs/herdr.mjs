// What Herdr gives the panel, controlled by the tests through `herdr`.
export const herdr = {
  terminals: [],
  runs: [],
  execs: [],
  files: {},
  reads: [],
  // (command, args, options) => { stdout } or a throw
  answer: () => ({ stdout: "" }),
};

export const terminals = () => herdr.terminals;
export const run = (...args) => herdr.runs.push(args);
export const checking = () => true;
export const props = () => herdr.props;

// files: { path: text }; a missing path throws, as a missing file does.
export async function readTextFile(path, options) {
  herdr.reads.push({ path, options });
  if (!(path in herdr.files)) throw new Error(`No such file: ${path}`);
  return herdr.files[path];
}

export async function exec(command, args, options) {
  herdr.execs.push({ command, args, options });
  return herdr.answer(command, args, options);
}

// Colours come back as their own names.
export const theme = () => new Proxy({}, { get: (_, name) => name });
