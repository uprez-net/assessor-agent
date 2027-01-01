import { expect, test } from "bun:test";
import { resolve } from "node:path";
import type { CommandUnknownOpts } from "@commander-js/extra-typings";
import { buildProgram } from "#src/program.ts";

const REFERENCE = resolve(import.meta.dir, "..", "..", "..", "docs", "cli.md");

/** Each command with its full name, such as `aa model set`. */
const commandsOf = (command: CommandUnknownOpts, name: string): [string, CommandUnknownOpts][] =>
  command.commands.flatMap((child): [string, CommandUnknownOpts][] => {
    const path = `${name} ${child.name()}`;
    return [[path, child], ...commandsOf(child, path)];
  });

/** docs/cli.md by heading: the text from each command's heading to the next heading. */
async function sections(): Promise<Map<string, string>> {
  const parts = (await Bun.file(REFERENCE).text()).split(/^#{2,5} /m);
  return new Map(
    parts.flatMap((part): [string, string][] => {
      const name = /^`(aa [^`]+)`/.exec(part)?.[1];
      return name === undefined ? [] : [[name, part]];
    }),
  );
}

test("docs/cli.md has every command that help lists, with every option", async () => {
  const written = await sections();
  const program = buildProgram();
  const help = program.createHelp();
  const shown = new Set(help.visibleCommands(program).map((command) => command.name()));
  const commands = commandsOf(program, "aa").filter(([path]) =>
    shown.has(path.split(" ")[1] ?? ""),
  );

  expect([...written.keys()].sort()).toEqual(commands.map(([path]) => path).sort());
  const missing = commands.flatMap(([path, command]) =>
    command.options
      .filter(
        (option) => !option.hidden && !written.get(path)?.includes(option.long ?? option.flags),
      )
      .map((option) => `${path} ${option.long}`),
  );
  expect(missing).toEqual([]);
});
